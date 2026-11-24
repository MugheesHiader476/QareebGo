/** Phone login: verify code → find or create the user → device + session → tokens. */
import { Injectable } from '@nestjs/common';
import {
	type AccountType,
	accountTypeOf,
	type AuthTokens,
	type DeviceInfo,
	type OtpVerifyResponse,
} from '@qareebgo/shared';
import { mismatch } from './account-type.js';
import { OutboxService } from '../events/outbox.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { OtpService } from './otp.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import { UsersService } from './users.service.js';

type Meta = { ip?: string; userAgent?: string };

@Injectable()
export class AuthService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly otp: OtpService,
		private readonly sessions: SessionService,
		private readonly tokens: TokenService,
		private readonly users: UsersService,
		private readonly outbox: OutboxService,
	) {}

	async verifyOtp(
		requestId: string,
		code: string,
		device: DeviceInfo,
		meta: Meta,
		accountType?: AccountType,
	): Promise<OtpVerifyResponse> {
		// A number of another account type is refused BEFORE the code is used up, so the app can
		// retry with the right type without a new SMS (D-082). Only checked after the code matched:
		// nobody learns what a number is registered as without owning it.
		const phone = await this.otp.verify(requestId, code, async (verified) => {
			if (!accountType) return;
			const existing = await this.prisma.user.findUnique({
				where: { phoneE164: verified },
				select: { status: true, roles: { select: { role: true } } },
			});
			if (!existing || existing.status === 'DELETED') return;
			const registeredAs = accountTypeOf(existing.roles.map((r) => r.role));
			if (registeredAs !== accountType) throw mismatch(registeredAs);
		});

		const result = await this.prisma.$transaction(async (tx) => {
			let user = await tx.user.findUnique({ where: { phoneE164: phone } });
			const isNewUser = !user;
			if (!user) {
				user = await tx.user.create({
					data: {
						phoneE164: phone,
						phoneVerifiedAt: new Date(),
						roles: { create: { role: accountType ?? 'BUYER' } },
					},
				});
				await this.outbox.add(tx, {
					aggregateType: 'user',
					aggregateId: user.id,
					eventType: 'user.registered',
					payload: { userId: user.id },
				});
			}
			this.users.assertActive(user.status);
			await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

			const deviceId = await this.upsertDevice(tx, user.id, device);
			const session = await this.sessions.create(tx, { userId: user.id, deviceId, ...meta });
			return { userId: user.id, deviceId, session, isNewUser };
		});

		const tokens = await this.issueTokens(
			result.userId,
			result.session.sessionId,
			result.deviceId,
			{
				refreshToken: result.session.refreshToken,
				refreshTokenExpiresAt: result.session.refreshTokenExpiresAt,
			},
		);
		return { tokens, user: await this.users.me(result.userId), isNewUser: result.isNewUser };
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
