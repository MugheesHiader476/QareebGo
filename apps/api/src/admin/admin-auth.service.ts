/**
 * Staff login (docs/plan/05 §3): email + password (argon2id) + mandatory 6-digit TOTP code.
 *
 *  - 5 wrong passwords → locked for 15 minutes. Unknown emails take the same time as known ones
 *    (a dummy hash is checked) so attackers cannot discover staff emails.
 *  - First login sets up the authenticator app (QR code); the TOTP secret is stored encrypted.
 *  - A code can be used only once (replay protection per 30-second time step).
 *  - Sessions: refresh tokens rotate (reuse → whole family revoked), expire after 30 idle
 *    minutes and 12 hours in total. Every login, failure and logout is audit-logged.
 *  - Refresh grace window (D-041): the admin panel can send several refreshes with the same token
 *    at once (parallel page loads). For REFRESH_GRACE_SECONDS after a rotation, the same old token
 *    gets the SAME new session back (cached encrypted in Redis) instead of counting as theft.
 *    Reuse after the window still revokes the whole family.
 */
import { Injectable } from '@nestjs/common';
import type { AdminLoginResponse, AdminMe, AdminSession } from '@qareebgo/shared';
import argon2 from 'argon2';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import { v7 as uuidv7 } from 'uuid';
import { revokedAdminSessionKey } from '../auth/auth.guard.js';
import { TokenService } from '../auth/token.service.js';
import { AppError } from '../common/app-error.js';
import { decrypt, encrypt, randomToken, sha256 } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { AuditService } from './audit.service.js';
import { permissionsFor } from './permissions.js';

const MAX_FAILED = 5;
export const REFRESH_GRACE_SECONDS = 20;
/** How long a duplicate refresh waits for the parallel one that is still rotating. */
const GRACE_WAIT_MS = 2000;
const GRACE_POLL_MS = 50;
export const refreshGraceKey = (refreshToken: string) =>
	`admin:refresh:grace:${Buffer.from(sha256(refreshToken)).toString('hex')}`;
type GraceEntry = { sessionId: string; session: AdminSession };
const LOCK_MINUTES = 15;
const TOTP_ISSUER = 'QareebGo';

type Meta = { ip?: string; userAgent?: string; requestId?: string };

const INVALID_LOGIN = () =>
	AppError.unauthorized('ADMIN_LOGIN_INVALID', 'Wrong email or password.');

@Injectable()
export class AdminAuthService {
	/** Hash of a random string: verified when the email is unknown, so timing is the same. */
	private readonly dummyHash = argon2.hash(randomToken(), { type: argon2.argon2id });

	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly tokens: TokenService,
		private readonly audit: AuditService,
	) {}

	async login(email: string, password: string, meta: Meta): Promise<AdminLoginResponse> {
		const admin = await this.prisma.adminUser.findUnique({ where: { email } });
		if (!admin) {
			await argon2.verify(await this.dummyHash, password).catch(() => false);
			await this.audit.record({
				actorType: 'SYSTEM',
				action: 'admin.login_failed',
				entityType: 'admin_email',
				after: { reason: 'unknown_email' },
				ip: meta.ip,
				requestId: meta.requestId,
			});
			throw INVALID_LOGIN();
		}
		if (admin.status !== 'ACTIVE') {
			await argon2.verify(admin.passwordHash, password).catch(() => false);
			throw INVALID_LOGIN();
		}
		if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
			const seconds = Math.ceil((admin.lockedUntil.getTime() - Date.now()) / 1000);
			throw new AppError(
				429,
				'ADMIN_LOCKED',
				`Too many wrong passwords. Try again in ${Math.ceil(seconds / 60)} minutes.`,
				{ retryAfterSeconds: seconds },
				{ 'Retry-After': String(seconds) },
			);
		}

		const ok = await argon2.verify(admin.passwordHash, password).catch(() => false);
		if (!ok) {
			// Atomic increment (SEC-F01): a read-then-write count let parallel guesses each see the
			// same old value, so a burst of wrong passwords counted as one and never locked.
			const { failedAttempts: failed } = await this.prisma.adminUser.update({
				where: { id: admin.id },
				data: { failedAttempts: { increment: 1 } },
				select: { failedAttempts: true },
			});
			const lock = failed >= MAX_FAILED;
			if (lock)
				await this.prisma.adminUser.updateMany({
					where: { id: admin.id, failedAttempts: { gte: MAX_FAILED } },
					data: {
						failedAttempts: 0,
						lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000),
					},
				});
			await this.audit.record({
				actorType: 'ADMIN',
				actorId: admin.id,
				action: lock ? 'admin.locked' : 'admin.login_failed',
				entityType: 'admin_user',
				entityId: admin.id,
				after: { failedAttempts: failed },
				ip: meta.ip,
				requestId: meta.requestId,
			});
			throw INVALID_LOGIN();
		}
		if (admin.failedAttempts > 0) {
			await this.prisma.adminUser.update({
				where: { id: admin.id },
				data: { failedAttempts: 0, lockedUntil: null },
			});
		}

		if (!admin.totpEnabledAt) {
			// First login (or 2-step reset): create a fresh secret, encrypted at rest.
			const secret = generateSecret();
			await this.prisma.adminUser.update({
				where: { id: admin.id },
				data: { totpSecretEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, secret) },
			});
			return {
				step: 'TOTP_SETUP',
				challengeToken: await this.tokens.signAdminChallenge(admin.id, 'totp-setup'),
				otpauthUrl: generateURI({ issuer: TOTP_ISSUER, label: admin.email, secret }),
				manualKey: secret,
			};
		}
		return {
			step: 'TOTP_REQUIRED',
			challengeToken: await this.tokens.signAdminChallenge(admin.id, 'totp'),
		};
	}

	/** Second step: check the 6-digit code and open a session. */
	async completeTotp(challengeToken: string, code: string, meta: Meta): Promise<AdminSession> {
		const adminId = await this.challengeAdminId(challengeToken);
		const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
		if (!admin || admin.status !== 'ACTIVE' || !admin.totpSecretEnc)
			throw AppError.unauthorized('CHALLENGE_INVALID', 'Please log in again.');

		// Brute-force guard on the code step as well.
		const attemptsKey = `admin:totp:attempts:${admin.id}`;
		const attempts = await this.redis.client.incr(attemptsKey);
		if (attempts === 1) await this.redis.client.expire(attemptsKey, 300);
		if (attempts > MAX_FAILED)
			throw new AppError(
				429,
				'ADMIN_LOCKED',
				'Too many wrong codes. Please log in again in a few minutes.',
			);

		const secret = decrypt(this.env.DATA_ENCRYPTION_KEY, admin.totpSecretEnc);
		const result = await verifyTotp({ secret, token: code, epochTolerance: 30 });
		if (!result.valid) {
			await this.audit.record({
				actorType: 'ADMIN',
				actorId: admin.id,
				action: 'admin.totp_failed',
				entityType: 'admin_user',
				entityId: admin.id,
				ip: meta.ip,
				requestId: meta.requestId,
			});
			throw AppError.unauthorized(
				'TOTP_INVALID',
				'Wrong code. Check the authenticator app and try again.',
			);
		}
		// Each 30-second code works once.
		const step = (result as { timeStep?: number }).timeStep ?? 0;
		const fresh = await this.redis.client.set(
			`admin:totp:used:${admin.id}:${step}`,
			'1',
			'EX',
			120,
			'NX',
		);
		if (fresh !== 'OK')
			throw AppError.unauthorized(
				'TOTP_REUSED',
				'This code was already used. Wait for the next one.',
			);
		await this.redis.client.del(attemptsKey);

		const firstSetup = !admin.totpEnabledAt;
		await this.prisma.adminUser.update({
			where: { id: admin.id },
			data: { lastLoginAt: new Date(), ...(firstSetup ? { totpEnabledAt: new Date() } : {}) },
		});
		const session = await this.openSession(
			admin.id,
			uuidv7(),
			new Date(Date.now() + this.env.ADMIN_ABSOLUTE_TIMEOUT_HOURS * 3_600_000),
			meta,
		);
		await this.audit.record({
			actorType: 'ADMIN',
			actorId: admin.id,
			action: firstSetup ? 'admin.totp_enabled' : 'admin.login',
			entityType: 'admin_user',
			entityId: admin.id,
			ip: meta.ip,
			requestId: meta.requestId,
		});
		return this.toSession(admin.id, session);
	}

	async refresh(refreshToken: string, meta: Meta): Promise<AdminSession> {
		const found = await this.prisma.adminSession.findUnique({
			where: { refreshTokenHash: sha256(refreshToken) },
		});
		if (!found) throw AppError.unauthorized('REFRESH_INVALID', 'Please log in again.');
		if (found.rotatedAt) {
			const repeat = await this.graceRepeat(refreshToken, found.rotatedAt);
			if (repeat) return repeat;
			await this.revokeFamily(found.familyId, 'refresh_token_reuse');
			await this.audit.record({
				actorType: 'ADMIN',
				actorId: found.adminId,
				action: 'admin.refresh_reused',
				entityType: 'admin_user',
				entityId: found.adminId,
				ip: meta.ip,
				requestId: meta.requestId,
			});
			throw AppError.unauthorized(
				'REFRESH_REUSED',
				'For your safety you have been logged out. Please log in again.',
			);
		}
		const now = Date.now();
		if (
			found.revokedAt ||
			found.expiresAt.getTime() <= now ||
			found.absoluteExpiresAt.getTime() <= now
		) {
			throw AppError.unauthorized(
				'SESSION_EXPIRED',
				'Your session has ended. Please log in again.',
			);
		}
		const admin = await this.prisma.adminUser.findUnique({ where: { id: found.adminId } });
		if (!admin || admin.status !== 'ACTIVE') throw AppError.unauthorized();

		const claimed = await this.prisma.adminSession.updateMany({
			where: { id: found.id, rotatedAt: null, revokedAt: null },
			data: {
				rotatedAt: new Date(),
				revokedAt: new Date(),
				revokedReason: 'rotated',
				lastUsedAt: new Date(),
			},
		});
		if (claimed.count !== 1) {
			// A parallel refresh with the same token won the race: wait for its result.
			const repeat = await this.graceRepeat(refreshToken, new Date());
			if (repeat) return repeat;
			throw AppError.unauthorized('REFRESH_REUSED', 'Please log in again.');
		}
		const next = await this.openSession(
			found.adminId,
			found.familyId,
			found.absoluteExpiresAt,
			meta,
		);
		const session = await this.toSession(found.adminId, next);
		const entry: GraceEntry = { sessionId: next.id, session };
		await this.redis.client.set(
			refreshGraceKey(refreshToken),
			Buffer.from(encrypt(this.env.DATA_ENCRYPTION_KEY, JSON.stringify(entry))).toString('base64'),
			'EX',
			REFRESH_GRACE_SECONDS,
		);
		return session;
	}

	/**
	 * Inside the grace window, returns the session the first refresh with this token produced
	 * (waiting briefly if that refresh is still running). Null = genuine reuse.
	 */
	private async graceRepeat(refreshToken: string, rotatedAt: Date): Promise<AdminSession | null> {
		if (Date.now() - rotatedAt.getTime() > REFRESH_GRACE_SECONDS * 1000) return null;
		const key = refreshGraceKey(refreshToken);
		const deadline = Date.now() + GRACE_WAIT_MS;
		let cached = await this.redis.client.get(key);
		while (!cached && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, GRACE_POLL_MS));
			cached = await this.redis.client.get(key);
		}
		if (!cached) return null;
		const entry = JSON.parse(
			decrypt(this.env.DATA_ENCRYPTION_KEY, Buffer.from(cached, 'base64')),
		) as GraceEntry;
		// The new session may have been ended since (logout, suspension): then this is not a repeat.
		const successor = await this.prisma.adminSession.findUnique({
			where: { id: entry.sessionId },
			select: { revokedAt: true },
		});
		return successor && !successor.revokedAt ? entry.session : null;
	}

	async logout(adminId: string, sessionId: string, meta: Meta): Promise<void> {
		const session = await this.prisma.adminSession.findFirst({ where: { id: sessionId, adminId } });
		if (session) await this.revokeFamily(session.familyId, 'logout');
		await this.audit.record({
			actorType: 'ADMIN',
			actorId: adminId,
			action: 'admin.logout',
			entityType: 'admin_user',
			entityId: adminId,
			ip: meta.ip,
			requestId: meta.requestId,
		});
	}

	async me(adminId: string): Promise<AdminMe> {
		const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
		if (!admin || admin.status !== 'ACTIVE') throw AppError.unauthorized();
		return {
			id: admin.id,
			email: admin.email,
			fullName: admin.fullName,
			role: admin.adminRole,
			permissions: permissionsFor(admin.adminRole),
			districtIds: admin.districtIds,
		};
	}

	private async challengeAdminId(token: string): Promise<string> {
		try {
			return await this.tokens.verifyAdminChallenge(token, 'totp');
		} catch {
			return this.tokens.verifyAdminChallenge(token, 'totp-setup');
		}
	}

	private async openSession(
		adminId: string,
		familyId: string,
		absoluteExpiresAt: Date,
		meta: Meta,
	) {
		const refreshToken = randomToken();
		const idleExpiry = new Date(Date.now() + this.env.ADMIN_IDLE_TIMEOUT_MINUTES * 60_000);
		const expiresAt = idleExpiry < absoluteExpiresAt ? idleExpiry : absoluteExpiresAt;
		const row = await this.prisma.adminSession.create({
			data: {
				adminId,
				refreshTokenHash: sha256(refreshToken),
				familyId,
				expiresAt,
				absoluteExpiresAt,
				ip: meta.ip?.slice(0, 64),
				userAgent: meta.userAgent?.slice(0, 256),
			},
		});
		return { id: row.id, refreshToken, expiresAt };
	}

	private async toSession(
		adminId: string,
		session: { id: string; refreshToken: string; expiresAt: Date },
	): Promise<AdminSession> {
		const admin = await this.me(adminId);
		const access = await this.tokens.signAdmin({
			sub: adminId,
			sid: session.id,
			role: admin.role,
			dist: admin.districtIds,
		});
		return {
			accessToken: access.token,
			accessTokenExpiresIn: access.expiresIn,
			refreshToken: session.refreshToken,
			refreshTokenExpiresAt: session.expiresAt.toISOString(),
			admin,
		};
	}

	private async revokeFamily(familyId: string, reason: string): Promise<void> {
		const sessions = await this.prisma.adminSession.findMany({
			where: { familyId },
			select: { id: true },
		});
		await this.prisma.adminSession.updateMany({
			where: { familyId, revokedAt: null },
			data: { revokedAt: new Date(), revokedReason: reason },
		});
		const pipeline = this.redis.client.pipeline();
		for (const s of sessions)
			pipeline.set(
				revokedAdminSessionKey(s.id),
				'1',
				'EX',
				this.env.ADMIN_ACCESS_TOKEN_TTL_SECONDS + 60,
			);
		await pipeline.exec();
	}
}
