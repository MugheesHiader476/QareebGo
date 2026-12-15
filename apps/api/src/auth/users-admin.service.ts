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

	async setStatus(
		admin: AuthAdmin,
		userId: string,
		body: AdminUserStatusBody,
	): Promise<AdminUserView> {
		requireAllDistricts(admin);
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			select: { status: true, phoneE164: true },
		});
		if (!user || user.status === 'DELETED') throw NOT_FOUND();
		await this.prisma.$transaction(async (tx) => {
			await tx.user.update({ where: { id: userId }, data: { status: body.status } });
			if (body.status === 'BANNED') {
				const already = await tx.bannedIdentity.findFirst({ where: { phoneE164: user.phoneE164 } });
				if (!already)
					await tx.bannedIdentity.create({
						data: { phoneE164: user.phoneE164, reason: body.reason, bannedBy: admin.id },
					});
			}
			if (body.status !== 'ACTIVE')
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
