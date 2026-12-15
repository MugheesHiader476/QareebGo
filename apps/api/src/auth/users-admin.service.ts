/**
 * Staff account help (D-089; owner checks 3 and 10). Recovery without SMS:
 *  - find an account by phone number (masked in the answer);
 *  - issue a one-time reset code ONLY after a recorded identity check:
 *      KYC_SELFIE    needs approved shop / rider KYC on file,
 *      ORDER_DETAILS needs at least one past order,
 *      OTHER         super admin only;
 *    the code is single use, valid 30 minutes, replaces any earlier code, is stored as an HMAC and
 *    is never written to the audit log (the interceptor records only the request body, scrubbed);
 *    the account's phones get a push at once, so a wrongly issued code alerts the real owner;
 *  - suspend / ban / restore an account; a ban also blocks the number from signing up again and
 *    logs out every phone.
 * Staff can never mark a number as ownership-verified (only PhoneVerificationPolicy can).
 */
import { Injectable } from '@nestjs/common';
import {
	accountTypeOf,
	type AdminIssueResetCodeBody,
	type AdminResetCodeResponse,
	type AdminUserStatusBody,
	type AdminUserView,
	maskPhone,
} from '@qareebgo/shared';
import type { AuthAdmin } from './auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { OutboxService } from '../events/outbox.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

/**
 * Accounts have no district, so banning or issuing a reset code is for staff who cover every district
 * (D-108). District-limited staff ask them.
 */
const requireAllDistricts = (admin: AuthAdmin) => {
	if (admin.districtIds.length)
		throw AppError.forbidden(
			'ALL_DISTRICTS_ONLY',
			'Only staff who cover every district can do this. Ask a super admin or all-district staff.',
		);
};

const NOT_FOUND = () => AppError.notFound('USER_NOT_FOUND', 'No account with this number.');

@Injectable()
export class UsersAdminService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly passwords: PasswordService,
		private readonly sessions: SessionService,
		private readonly rateLimit: RateLimitService,
		private readonly outbox: OutboxService,
		private readonly orders: OrdersService,
	) {}

	async lookup(phone: string): Promise<AdminUserView> {
		const user = await this.prisma.user.findUnique({
			where: { phoneE164: phone },
			select: { id: true },
		});
		if (!user) throw NOT_FOUND();
		return this.view(user.id);
	}

	async issueResetCode(
		admin: AuthAdmin,
		userId: string,
		body: AdminIssueResetCodeBody,
	): Promise<AdminResetCodeResponse> {
		requireAllDistricts(admin);
		await this.rateLimit.consume(`reset-code:admin:${admin.id}`, 10, 3600);
		await this.rateLimit.consume(`reset-code:user:${userId}`, 3, 24 * 3600);
		const user = await this.view(userId);
		if (user.status !== 'ACTIVE')
			throw AppError.conflict('ACCOUNT_NOT_ACTIVE', 'Only active accounts can get a reset code.');
		if (body.identityCheck === 'KYC_SELFIE' && !user.kycOnFile)
			throw AppError.badRequest(
				'IDENTITY_CHECK_UNAVAILABLE',
				'This account has no approved shop or rider KYC to compare with.',
			);
		if (body.identityCheck === 'ORDER_DETAILS' && user.ordersCount === 0)
			throw AppError.badRequest(
				'IDENTITY_CHECK_UNAVAILABLE',
				'This account has no orders to ask about. Use another check.',
			);
		if (body.identityCheck === 'OTHER' && admin.role !== 'SUPER_ADMIN')
			throw AppError.forbidden('FORBIDDEN', 'Only a super admin may use another identity check.');

		const reset = this.passwords.newResetCode();
		await this.prisma.$transaction(async (tx) => {
			// One active code at a time: a new code replaces the old one.
			await tx.user.update({
				where: { id: userId },
				data: { resetCodeHash: reset.hash, resetCodeExpiresAt: reset.expiresAt },
			});
			await this.outbox.add(tx, {
				aggregateType: 'user',
				aggregateId: userId,
				eventType: 'user.reset_code_issued',
				payload: { userId, adminId: admin.id, identityCheck: body.identityCheck },
			});
		});
		return { code: reset.code, expiresAt: reset.expiresAt.toISOString() };
	}

	/**
	 * Suspend / ban / restore an account (D-108, D-113). In the same transaction:
	 *  - the owner's shop and rider profile stop too (source ACCOUNT) — a banned shop owner's shop
	 *    disappears from buyers at once, a banned rider goes offline and gets no new jobs (the worker
	 *    hands any job not yet picked up back to dispatch, on `rider.suspended`);
	 *  - the owner cannot log in any more, so the shop's orders not yet handed over are cancelled as
	 *    SHOP_UNAVAILABLE (buyer told why) and orders already out or coming back get a staff alert;
	 *  - restoring the account brings back ONLY what the account suspension stopped; a shop or rider
	 *    that staff (or strikes) stopped stays stopped until staff restore it;
	 *  - a ban also blocks the number and the CNIC(s) on the account's KYC from signing up again.
	 */
	async setStatus(
		admin: AuthAdmin,
		userId: string,
		body: AdminUserStatusBody,
	): Promise<AdminUserView> {
		requireAllDistricts(admin);
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			select: {
				status: true,
				phoneE164: true,
				shop: { select: { id: true } },
				riderProfile: { select: { id: true } },
			},
		});
		if (!user || user.status === 'DELETED') throw NOT_FOUND();
		const stopping = body.status !== 'ACTIVE';
		await this.prisma.$transaction(async (tx) => {
			await tx.user.update({ where: { id: userId }, data: { status: body.status } });
			const shop = user.shop;
			if (shop) {
				const changed = stopping
					? await tx.shop.updateMany({
							where: { id: shop.id, status: 'ACTIVE' },
							data: {
								status: 'SUSPENDED',
								suspensionSource: 'ACCOUNT',
								suspendedAt: new Date(),
								suspensionReason: body.reason,
							},
						})
					: await tx.shop.updateMany({
							where: { id: shop.id, status: 'SUSPENDED', suspensionSource: 'ACCOUNT' },
							data: {
								status: 'ACTIVE',
								suspensionSource: null,
								suspendedAt: null,
								suspensionReason: null,
							},
						});
				// The owner can no longer log in (suspended and banned accounts are refused), so nothing
				// they still had to do will happen: cancel what was not handed over yet, alert staff about
				// what is already out. Also when staff had paused the shop before.
				if (stopping) await this.orders.stopForOwner(tx, shop.id, admin.id, body.reason);
				if (changed.count)
					await this.outbox.add(tx, {
						aggregateType: 'shop',
						aggregateId: shop.id,
						eventType: stopping ? 'shop.suspended' : 'shop.restored',
						payload: { shopId: shop.id, userId, source: 'ACCOUNT' },
					});
			}
			const rider = user.riderProfile;
			if (rider) {
				const riderStatus = body.status === 'BANNED' ? 'BANNED' : 'SUSPENDED';
				const changed = stopping
					? await tx.riderProfile.updateMany({
							where: {
								id: rider.id,
								OR: [
									{ status: 'ACTIVE' },
									// Suspended account now banned: the rider profile follows.
									{ status: { in: ['SUSPENDED', 'BANNED'] }, suspensionSource: 'ACCOUNT' },
								],
							},
							data: { status: riderStatus, suspensionSource: 'ACCOUNT', availability: 'OFFLINE' },
						})
					: await tx.riderProfile.updateMany({
							where: {
								id: rider.id,
								status: { in: ['SUSPENDED', 'BANNED'] },
								suspensionSource: 'ACCOUNT',
							},
							data: { status: 'ACTIVE', suspensionSource: null, availability: 'OFFLINE' },
						});
				if (changed.count && stopping)
					await this.outbox.add(tx, {
						aggregateType: 'rider',
						aggregateId: rider.id,
						eventType: 'rider.suspended',
						payload: { riderId: rider.id, userId, reason: 'ACCOUNT' },
					});
			}
			if (body.status === 'BANNED') {
				const already = await tx.bannedIdentity.findFirst({ where: { phoneE164: user.phoneE164 } });
				if (!already)
					await tx.bannedIdentity.create({
						data: { phoneE164: user.phoneE164, reason: body.reason, bannedBy: admin.id },
					});
				// The CNIC(s) from the account's shop / rider KYC: a new SIM must not get a new shop.
				const subjects = [shop?.id, rider?.id].filter((id): id is string => Boolean(id));
				const kyc = subjects.length
					? await tx.verificationRequest.findMany({
							where: { subjectId: { in: subjects }, cnicHmac: { not: null } },
							select: { cnicHmac: true },
						})
					: [];
				const seen = new Set<string>();
				for (const { cnicHmac } of kyc) {
					if (!cnicHmac) continue;
					const key = Buffer.from(cnicHmac).toString('hex');
					if (seen.has(key)) continue;
					seen.add(key);
					const listed = await tx.bannedIdentity.findFirst({ where: { cnicHmac } });
					if (!listed)
						await tx.bannedIdentity.create({
							data: { cnicHmac, reason: body.reason, bannedBy: admin.id },
						});
				}
			}
			if (stopping)
				await this.sessions.revokeAllForUser(userId, `STAFF_${body.status}`, undefined, tx);
		});
		return this.view(userId);
	}

	private async view(userId: string): Promise<AdminUserView> {
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			select: {
				id: true,
				phoneE164: true,
				fullName: true,
				status: true,
				createdAt: true,
				lastLoginAt: true,
				passwordHash: true,
				phoneVerifiedAt: true,
				phoneVerificationMethod: true,
				resetCodeExpiresAt: true,
				roles: { select: { role: true } },
				shop: { select: { status: true } },
				riderProfile: { select: { status: true } },
				_count: { select: { orders: true } },
			},
		});
		if (!user) throw NOT_FOUND();
		const approved = (s?: string) => s === 'ACTIVE' || s === 'SUSPENDED';
		const banned = await this.prisma.bannedIdentity.count({ where: { phoneE164: user.phoneE164 } });
		return {
			id: user.id,
			phone: maskPhone(user.phoneE164),
			fullName: user.fullName,
			accountType: accountTypeOf(user.roles.map((r) => r.role)),
			status: user.status,
			createdAt: user.createdAt.toISOString(),
			lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
			hasPassword: user.passwordHash !== null,
			phoneVerified: user.phoneVerifiedAt !== null,
			phoneVerificationMethod: user.phoneVerificationMethod,
			kycOnFile: approved(user.shop?.status) || approved(user.riderProfile?.status),
			ordersCount: user._count.orders,
			resetCodeActiveUntil:
				user.resetCodeExpiresAt && user.resetCodeExpiresAt.getTime() > Date.now()
					? user.resetCodeExpiresAt.toISOString()
					: null,
			banned: banned > 0,
		};
	}
}
