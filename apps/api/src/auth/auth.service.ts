/**
 * Phone + password sign-in (D-089; replaces SMS OTP, D-005). The phone number is the account key and
 * a contact number — NOT proof of ownership (phoneVerifiedAt is set only via PhoneVerificationPolicy).
 * One phone number = one account type (D-082), enforced by the unique phone_e164 column.
 */
import { Injectable } from '@nestjs/common';
import {
	type AccountType,
	accountTypeOf,
	type AuthResponse,
	type AuthTokens,
	type DeviceInfo,
} from '@qareebgo/shared';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { OutboxService } from '../events/outbox.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { mismatch } from './account-type.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import { UsersService } from './users.service.js';

type Meta = { ip?: string; userAgent?: string };
/**
 * Wrong-password limits (owner check 4: the lock must not be a tool to lock owners out).
 * A "network" is the client IPv4 address, or the /64 prefix of an IPv6 address (one home or phone
 * connection — rotating addresses inside it does not give more tries).
 *  - per number + network: 5 wrong tries → that network waits 15 min (checked FIRST: a locked
 *    network's requests add nothing to the daily count);
 *  - per number + network per day: at most 10 tries count towards the daily total;
 *  - per number, all networks: 50 wrong tries a day → the number is locked for everyone until the
 *    window ends or the owner resets with the recovery / staff code.
 * So locking a number for everyone needs at least 5 different networks guessing for a day; phones
 * already signed in keep working.
 */
export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCK_SECONDS = 15 * 60;
export const LOGIN_NETWORK_DAILY_MAX_FAILS = 10;
export const LOGIN_DAILY_MAX_FAILS = 50;
const DAY = 24 * 3600;

/** IPv4 as is; IPv6 → its /64 prefix; IPv4-mapped IPv6 → the IPv4 address. */
export function networkOf(ip: string | undefined): string {
	if (!ip) return 'unknown';
	const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
	if (v4) return v4[1] as string;
	if (!ip.includes(':')) return ip;
	const [head = '', tail = ''] = ip.toLowerCase().split('%')[0]!.split('::');
	const h = head ? head.split(':') : [];
	const t = ip.includes('::') && tail ? tail.split(':') : [];
	const full = ip.includes('::')
		? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
		: h;
	return `${full
		.slice(0, 4)
		.map((x) => x.replace(/^0+(?=.)/, ''))
		.join(':')}::/64`;
}

const failKeys = (phone: string, ip: string | undefined) => {
	const net = networkOf(ip);
	return {
		net: `login:fail:${phone}:${net}`,
		netDay: `login:fail:netday:${phone}:${net}`,
		day: `login:fail:day:${phone}`,
	};
};
const BAD_CREDENTIALS = () =>
	AppError.unauthorized('INVALID_CREDENTIALS', 'Wrong phone number or password.');
const BAD_CODE = () =>
	AppError.badRequest('RESET_CODE_INVALID', 'This code is not valid for this number.');

@Injectable()
export class AuthService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly passwords: PasswordService,
		private readonly rateLimit: RateLimitService,
		private readonly redis: RedisService,
		private readonly sessions: SessionService,
		private readonly tokens: TokenService,
		private readonly users: UsersService,
		private readonly outbox: OutboxService,
	) {}

	/** Creates an account of exactly one type for a number not registered yet. */
	async register(
		phone: string,
		password: string,
		accountType: AccountType,
		device: DeviceInfo,
		meta: Meta,
	): Promise<AuthResponse> {
		await this.rateLimit.consume(`register:ip:${meta.ip ?? 'unknown'}`, 10, 3600);
		this.assertStrong(password, phone);
		if (await this.prisma.bannedIdentity.findFirst({ where: { phoneE164: phone } }))
			throw AppError.forbidden(
				'ACCOUNT_BLOCKED',
				'This number cannot be used. Please contact QareebGo support.',
			);
		const passwordHash = await this.passwords.hash(password);
		const recovery = this.passwords.newRecoveryCode();
		try {
			const result = await this.prisma.$transaction(async (tx) => {
				const user = await tx.user.create({
					data: {
						phoneE164: phone,
						passwordHash,
						passwordSetAt: new Date(),
						recoveryCodeHash: recovery.hash,
						recoveryCodeCreatedAt: new Date(),
						roles: { create: { role: accountType } },
					},
				});
				await this.outbox.add(tx, {
					aggregateType: 'user',
					aggregateId: user.id,
					eventType: 'user.registered',
					payload: { userId: user.id },
				});
				return this.startSession(tx, user.id, device, meta);
			});
			return this.respond(result, true, recovery.code);
		} catch (error) {
			// Unique phone_e164: a second sign-up for the same number (also at the same moment) is refused.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict(
					'PHONE_TAKEN',
					'This number already has an account. Log in instead.',
				);
			throw error;
		}
	}

	async login(
		phone: string,
		password: string,
		device: DeviceInfo,
		meta: Meta,
		accountType?: AccountType,
	): Promise<AuthResponse> {
		await this.rateLimit.consume(`login:ip:${meta.ip ?? 'unknown'}`, 30, 600);
		// Reserve tries atomically BEFORE checking, so parallel guesses cannot exceed the limits. The
		// per-network limits are checked first, so a locked network never adds to the daily count.
		const keys = failKeys(phone, meta.ip);
		const locked = async (key: string) =>
			AppError.tooManyRequests(
				await this.redis.client.ttl(key),
				'LOGIN_LOCKED',
				'Too many wrong passwords. Please try again later or use your recovery code.',
			);
		if ((await this.reserveTry(keys.net, LOGIN_LOCK_SECONDS)) > LOGIN_MAX_FAILS)
			throw await locked(keys.net);
		if ((await this.reserveTry(keys.netDay, DAY)) > LOGIN_NETWORK_DAILY_MAX_FAILS)
			throw await locked(keys.netDay);
		if ((await this.reserveTry(keys.day, DAY)) > LOGIN_DAILY_MAX_FAILS)
			throw await locked(keys.day);
		const user = await this.prisma.user.findUnique({
			where: { phoneE164: phone },
			select: { id: true, status: true, passwordHash: true, roles: { select: { role: true } } },
		});
		const live = user && user.status !== 'DELETED' ? user : null;
		// Same answer and same work for: unknown number, no password yet, wrong password.
		if (!(await this.passwords.verify(live?.passwordHash ?? null, password)) || !live)
			throw BAD_CREDENTIALS();
		await this.redis.client.del(keys.net, keys.netDay, keys.day);
		const registeredAs = accountTypeOf(live.roles.map((r) => r.role));
		if (accountType && registeredAs !== accountType) throw mismatch(registeredAs); // only after the password matched
		this.users.assertActive(live.status);
		const result = await this.prisma.$transaction((tx) =>
			this.startSession(tx, live.id, device, meta),
		);
		return this.respond(result, false);
	}

	/** Signed in: change the password (current one needed unless the account never had one). */
	async changePassword(
		userId: string,
		sessionId: string,
		current: string | undefined,
		next: string,
	) {
		// A stolen session must not be able to guess the current password (5 tries / 15 min).
		await this.rateLimit.consume(`password-change:user:${userId}`, 5, 900);
		const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
		if (user.passwordHash && !(await this.passwords.verify(user.passwordHash, current ?? '')))
			throw AppError.unauthorized('INVALID_CREDENTIALS', 'Your current password is wrong.');
		this.assertStrong(next, user.phoneE164);
		const firstPassword = !user.passwordHash;
		const recovery = firstPassword ? this.passwords.newRecoveryCode() : null;
		const passwordHash = await this.passwords.hash(next);
		await this.prisma.$transaction(async (tx) => {
			await tx.user.update({
				where: { id: userId },
				data: {
					passwordHash,
					passwordSetAt: new Date(),
					...(recovery
						? { recoveryCodeHash: recovery.hash, recoveryCodeCreatedAt: new Date() }
						: {}),
				},
			});
			await this.passwordChangedEvent(tx, userId, firstPassword ? 'FIRST_PASSWORD' : 'CHANGED');
		});
		// Other devices must sign in again with the new password.
		await this.sessions.revokeAllForUser(userId, 'PASSWORD_CHANGED', sessionId);
		return recovery ? { recoveryCode: recovery.code } : {};
	}

	/** Forgot password: the saved recovery code or a staff-issued reset code (never the phone alone). */
	async resetPassword(
		phone: string,
		code: string,
		next: string,
		device: DeviceInfo,
		meta: Meta,
	): Promise<AuthResponse> {
		await this.rateLimit.consume(`reset:ip:${meta.ip ?? 'unknown'}`, 10, 3600);
		// Per number + network (a stranger cannot use up the owner's tries), plus a daily ceiling per number.
		// Per number + network, then a generous per-number ceiling: codes have 50-80 random bits, so the
		// ceiling only stops abuse; it must not let one stranger block the owner's recovery.
		const net = networkOf(meta.ip);
		await this.rateLimit.consume(`reset:phone-net:${phone}:${net}`, 5, 3600);
		await this.rateLimit.consume(`reset:phone-netday:${phone}:${net}`, 20, DAY);
		await this.rateLimit.consume(`reset:phone:${phone}`, 200, DAY);
		const user = await this.prisma.user.findUnique({ where: { phoneE164: phone } });
		if (!user || user.status === 'DELETED') throw BAD_CODE();
		const byRecovery = this.passwords.sameHash(user.recoveryCodeHash, code);
		const byStaff =
			!byRecovery &&
			user.resetCodeExpiresAt !== null &&
			user.resetCodeExpiresAt.getTime() > Date.now() &&
			this.passwords.sameHash(user.resetCodeHash, code);
		if (!byRecovery && !byStaff) throw BAD_CODE();
		this.assertStrong(next, phone);
		this.users.assertActive(user.status);
		const recovery = this.passwords.newRecoveryCode();
		const result = await this.prisma.$transaction(async (tx) => {
			// Single use: the update only succeeds while the same code is still stored.
			const used = await tx.user.updateMany({
				where: byRecovery
					? { id: user.id, recoveryCodeHash: user.recoveryCodeHash }
					: { id: user.id, resetCodeHash: user.resetCodeHash },
				data: {
					passwordHash: await this.passwords.hash(next),
					passwordSetAt: new Date(),
					recoveryCodeHash: recovery.hash,
					recoveryCodeCreatedAt: new Date(),
					resetCodeHash: null,
					resetCodeExpiresAt: null,
				},
			});
			if (used.count !== 1) throw BAD_CODE();
			await this.passwordChangedEvent(tx, user.id, byRecovery ? 'RECOVERY_CODE' : 'STAFF_CODE');
			await this.sessions.revokeAllForUser(user.id, 'PASSWORD_RESET', undefined, tx);
			return this.startSession(tx, user.id, device, meta);
		});
		const keys = failKeys(phone, meta.ip);
		await this.redis.client.del(keys.net, keys.netDay, keys.day);
		return this.respond(result, false, recovery.code);
	}

	/** Signed in + password: replace the recovery code (the old one stops working). */
	async newRecoveryCode(userId: string, password: string) {
		await this.rateLimit.consume(`recovery:user:${userId}`, 5, 3600);
		const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
		if (!(await this.passwords.verify(user.passwordHash, password))) throw BAD_CREDENTIALS();
		const recovery = this.passwords.newRecoveryCode();
		await this.prisma.user.update({
			where: { id: userId },
			data: { recoveryCodeHash: recovery.hash, recoveryCodeCreatedAt: new Date() },
		});
		return { recoveryCode: recovery.code };
	}

	/** Every phone of the account gets "your password was changed" (alerts the real owner). */
	private passwordChangedEvent(tx: Db, userId: string, how: string) {
		return this.outbox.add(tx, {
			aggregateType: 'user',
			aggregateId: userId,
			eventType: 'user.password_changed',
			payload: { userId, how },
		});
	}

	private assertStrong(password: string, phoneE164: string): void {
		const why = this.passwords.weakness(password, phoneE164);
		if (why) throw AppError.badRequest('PASSWORD_WEAK', why);
	}

	private async reserveTry(key: string, windowSeconds: number): Promise<number> {
		const tries = await this.redis.client.incr(key);
		if (tries === 1) await this.redis.client.expire(key, windowSeconds);
		return tries;
	}

	private async startSession(tx: Db, userId: string, device: DeviceInfo, meta: Meta) {
		await tx.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
		const deviceId = await this.upsertDevice(tx, userId, device);
		const session = await this.sessions.create(tx, { userId, deviceId, ...meta });
		return { userId, deviceId, session };
	}

	private async respond(
		r: {
			userId: string;
			deviceId: string;
			session: { sessionId: string; refreshToken: string; refreshTokenExpiresAt: Date };
		},
		isNewUser: boolean,
		recoveryCode?: string,
	): Promise<AuthResponse> {
		const tokens = await this.issueTokens(r.userId, r.session.sessionId, r.deviceId, r.session);
		return {
			tokens,
			user: await this.users.me(r.userId),
			isNewUser,
			...(recoveryCode ? { recoveryCode } : {}),
		};
	}

	async refresh(refreshToken: string, meta: Meta): Promise<AuthTokens> {
		const next = await this.sessions.rotate(refreshToken, meta);
		const { user } = await this.users.load(this.prisma, next.userId);
		this.users.assertActive(user.status);
		return this.issueTokens(next.userId, next.sessionId, next.deviceId, next);
	}

	private async issueTokens(
		userId: string,
		sessionId: string,
		deviceId: string | null,
		refresh: { refreshToken: string; refreshTokenExpiresAt: Date },
	): Promise<AuthTokens> {
		const { roles, capabilities } = await this.users.load(this.prisma, userId);
		const access = await this.tokens.signApp({
			sub: userId,
			sid: sessionId,
			did: deviceId,
			roles,
			cap: capabilities,
		});
		return {
			accessToken: access.token,
			accessTokenExpiresIn: access.expiresIn,
			refreshToken: refresh.refreshToken,
			refreshTokenExpiresAt: refresh.refreshTokenExpiresAt.toISOString(),
		};
	}

	/** One row per phone install. A push token moving to a new account follows the new owner. */
	private async upsertDevice(db: Db, userId: string, device: DeviceInfo): Promise<string> {
		const data = {
			userId,
			platform: device.platform ?? 'android',
			appVersion: device.appVersion,
			locale: device.locale,
			lastSeenAt: new Date(),
		};
		if (device.fcmToken) {
			const saved = await db.device.upsert({
				where: { fcmToken: device.fcmToken },
				create: { ...data, fcmToken: device.fcmToken },
				update: data,
			});
			return saved.id;
		}
		return (await db.device.create({ data })).id;
	}
}
