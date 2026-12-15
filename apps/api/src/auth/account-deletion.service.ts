/**
 * "Delete my account" (task 6.4 — Google Play requires in-app deletion; docs/plan/04 §6, 13 §2):
 *
 *  - The password is checked first (audit R-01, 5 tries / 15 min): a stolen or unlocked phone alone
 *    cannot wipe the account. Only SMS-era accounts that never had a password may skip it.
 *  - Refused while something is still running: the buyer's active orders; the shop's open orders or
 *    an unpaid QareebGo bill; the rider's current job or cash still to give back to a shop.
 *  - Otherwise, in ONE transaction: personal data is anonymised at once (name, phone number,
 *    saved addresses, delivery addresses on old orders, order-chat messages, push tokens,
 *    emergency contact); the shop
 *    is CLOSED and the rider account stopped; the account is marked DELETED and every login ends.
 *  - Order, ledger and audit rows stay (financial records, D-074) — linked to an anonymous user.
 *  - KYC files are kept for 1 year after closure (04 §6), then removed by the retention job.
 *  - The same phone number can sign up again later as a brand-new account.
 */
import { Injectable } from '@nestjs/common';
import { LEDGER_ACCOUNTS } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const ACTIVE_ORDER = [
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERY_FAILED',
	'DISPUTED',
] as const;
const RIDER_BUSY = [
	'ASSIGNED',
	'AT_PICKUP',
	'PICKED_UP',
	'AT_DROP',
	'FAILED',
	'RETURNING',
] as const;

@Injectable()
export class AccountDeletionService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly sessions: SessionService,
		private readonly passwords: PasswordService,
		private readonly rateLimit: RateLimitService,
	) {}

	async delete(userId: string, password: string | undefined): Promise<void> {
		// A stolen session must not be able to guess the password (same limit as password change).
		await this.rateLimit.consume(`delete:user:${userId}`, 5, 900);
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			include: { shop: true, riderProfile: true },
		});
		if (!user || user.status === 'DELETED') throw AppError.unauthorized();
		if (user.passwordHash && !(await this.passwords.verify(user.passwordHash, password ?? '')))
			throw AppError.unauthorized('INVALID_CREDENTIALS', 'Your password is wrong.');

		const activeAsBuyer = await this.prisma.order.count({
			where: { buyerUserId: userId, status: { in: [...ACTIVE_ORDER] } },
		});
		if (activeAsBuyer)
			throw AppError.conflict(
				'ACCOUNT_HAS_ACTIVE_ORDERS',
				'Please wait until your orders are finished.',
			);
		if (user.shop) {
			const open = await this.prisma.order.count({
				where: { shopId: user.shop.id, status: { in: [...ACTIVE_ORDER] } },
			});
			if (open)
				throw AppError.conflict('SHOP_HAS_ACTIVE_ORDERS', 'Your shop still has orders to finish.');
			const owed = await this.prisma.ledgerAccount.findUnique({
				where: { code: LEDGER_ACCOUNTS.shopPayable(user.shop.id) },
				select: { balance: { select: { balancePaisa: true } } },
			});
			if ((owed?.balance?.balancePaisa ?? 0n) > 0n)
				throw AppError.conflict('SHOP_OWES_QAREEBGO', 'Please pay your QareebGo bill first.');
		}
		if (user.riderProfile) {
			const busy = await this.prisma.delivery.count({
				where: { riderId: user.riderProfile.id, status: { in: [...RIDER_BUSY] } },
			});
			if (busy) throw AppError.conflict('RIDER_ON_JOB', 'Finish your current delivery first.');
			if (user.riderProfile.cashInHandPaisa > 0n)
				throw AppError.conflict(
					'RIDER_HOLDS_CASH',
					'Give the collected cash back to the shops first.',
				);
		}

		await this.prisma.$transaction(async (tx) => {
			// Lock the user row: a second delete (or a login) waits for this one.
			await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
			const moved = await tx.user.updateMany({
				where: { id: userId, status: { not: 'DELETED' } },
				data: {
					status: 'DELETED',
					deletedAt: new Date(),
					fullName: null,
					// Frees the real number for a new sign-up; unique and never a valid phone.
					phoneE164: `deleted:${userId}`,
					// Sign-in secrets and number evidence go with the account (D-089).
					passwordHash: null,
					passwordSetAt: null,
					recoveryCodeHash: null,
					recoveryCodeCreatedAt: null,
					resetCodeHash: null,
					resetCodeExpiresAt: null,
					phoneVerifiedAt: null,
					phoneVerificationMethod: null,
				},
			});
			if (moved.count !== 1) throw AppError.unauthorized();
			await tx.address.updateMany({
				where: { userId },
				data: {
					landmarkText: '—',
					areaName: null,
					contactPhone: null,
					label: '—',
					deletedAt: new Date(),
				},
			});
			// Delivery addresses on finished orders (kept for accounts, not for people).
			await tx.$executeRaw`
				UPDATE orders SET address_snapshot = '{"landmarkText":"—"}'::jsonb
				WHERE buyer_user_id = ${userId}::uuid`;
			await tx.device.deleteMany({ where: { userId } });
			// Order chat lines can hold phone numbers or payment screenshots (D-084): blank them.
			await tx.orderMessage.updateMany({
				where: { authorId: userId },
				data: { body: '—', photoFileId: null },
			});
			if (user.shop)
				await tx.shop.update({
					where: { id: user.shop.id },
					data: {
						status: 'CLOSED',
						isOpen: false,
						phonePublic: null,
						suspensionSource: null,
						suspendedAt: null,
						suspensionReason: null,
					},
				});
			if (user.riderProfile)
				await tx.riderProfile.update({
					where: { id: user.riderProfile.id },
					data: {
						status: 'SUSPENDED',
						suspensionSource: 'ACCOUNT',
						availability: 'OFFLINE',
						emergencyContact: null,
						emergencyContactName: null,
						lastLat: null,
						lastLng: null,
					},
				});
		});
		await this.sessions.revokeAllForUser(userId, 'account_deleted');
	}
}
