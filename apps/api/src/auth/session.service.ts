/**
 * Login sessions and refresh tokens for app users (docs/plan/05 §1 Tokens).
 *
 *  - Refresh tokens are 256-bit random strings; only their SHA-256 hash is stored.
 *  - Every refresh ROTATES the token (old one stops working, new one issued in the same family).
 *  - Presenting an already-rotated token means it was stolen or copied: the whole family
 *    (every token descended from that login) is revoked immediately.
 *  - Logout / suspension mark the session revoked in the database AND in Redis, so even the
 *    current 15-minute access token stops working on the next request.
 */
import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import { AppError } from '../common/app-error.js';
import { randomToken, sha256 } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

export const revokedSessionKey = (sessionId: string) => `revoked:sid:${sessionId}`;

export type NewSession = { sessionId: string; refreshToken: string; refreshTokenExpiresAt: Date };

@Injectable()
export class SessionService {
	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
	) {}

	async create(
		db: Db,
		input: {
			userId: string;
			deviceId: string | null;
			familyId?: string;
			ip?: string;
			userAgent?: string;
		},
	): Promise<NewSession> {
		const refreshToken = randomToken();
		const refreshTokenExpiresAt = new Date(
			Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
		);
		const session = await db.session.create({
			data: {
				userId: input.userId,
				deviceId: input.deviceId,
				refreshTokenHash: sha256(refreshToken),
				familyId: input.familyId ?? uuidv7(),
				expiresAt: refreshTokenExpiresAt,
				ip: input.ip?.slice(0, 64),
				userAgent: input.userAgent?.slice(0, 256),
			},
		});
		return { sessionId: session.id, refreshToken, refreshTokenExpiresAt };
	}

	/** Swaps a refresh token for a new one. Detects reuse of an old token. */
	async rotate(refreshToken: string, meta: { ip?: string; userAgent?: string }) {
		const found = await this.prisma.session.findUnique({
			where: { refreshTokenHash: sha256(refreshToken) },
		});
		if (!found) throw AppError.unauthorized('REFRESH_INVALID', 'Please log in again.');

		if (found.rotatedAt) {
			// A token that was already exchanged is being used again → treat as theft.
			await this.revokeFamily(found.familyId, 'refresh_token_reuse');
			throw AppError.unauthorized(
				'REFRESH_REUSED',
				'For your safety you have been logged out. Please log in again.',
			);
		}
		if (found.revokedAt || found.expiresAt.getTime() <= Date.now()) {
			throw AppError.unauthorized('REFRESH_INVALID', 'Please log in again.');
		}

		return this.prisma.$transaction(async (tx) => {
			// Conditional update: if two refreshes race, only one wins; the other is a reuse.
			const claimed = await tx.session.updateMany({
				where: { id: found.id, rotatedAt: null, revokedAt: null },
				data: {
					rotatedAt: new Date(),
					revokedAt: new Date(),
					revokedReason: 'rotated',
					lastUsedAt: new Date(),
				},
			});
			if (claimed.count !== 1) {
				throw AppError.unauthorized(
					'REFRESH_REUSED',
					'For your safety you have been logged out. Please log in again.',
				);
			}
			const next = await this.create(tx, {
				userId: found.userId,
				deviceId: found.deviceId,
				familyId: found.familyId,
				ip: meta.ip,
				userAgent: meta.userAgent,
			});
			return { ...next, userId: found.userId, deviceId: found.deviceId };
		});
	}

	async revoke(sessionId: string, reason: string): Promise<void> {
		await this.prisma.session.updateMany({
			where: { id: sessionId, revokedAt: null },
			data: { revokedAt: new Date(), revokedReason: reason },
		});
		await this.markRevoked([sessionId]);
	}

	async revokeFamily(familyId: string, reason: string): Promise<void> {
		const sessions = await this.prisma.session.findMany({
			where: { familyId },
			select: { id: true },
		});
		await this.prisma.session.updateMany({
			where: { familyId, revokedAt: null },
			data: { revokedAt: new Date(), revokedReason: reason },
		});
		await this.markRevoked(sessions.map((s) => s.id));
	}

	/** Logs a user out everywhere (used by "log out of all devices" and by suspensions). */
	async revokeAllForUser(
		userId: string,
		reason: string,
		exceptSessionId?: string,
		db: Db = this.prisma,
	): Promise<void> {
		const keep = exceptSessionId ? { id: { not: exceptSessionId } } : {};
		const sessions = await db.session.findMany({
			where: { userId, ...keep },
			select: { id: true },
		});
		await db.session.updateMany({
			where: { userId, revokedAt: null, ...keep },
			data: { revokedAt: new Date(), revokedReason: reason },
		});
		await this.markRevoked(sessions.map((s) => s.id));
	}

	async isRevoked(sessionId: string): Promise<boolean> {
		return (await this.redis.client.exists(revokedSessionKey(sessionId))) === 1;
	}

	/** Remember revoked ids for as long as an access token can live. */
	private async markRevoked(sessionIds: string[]): Promise<void> {
		if (sessionIds.length === 0) return;
		const pipeline = this.redis.client.pipeline();
		for (const id of sessionIds)
			pipeline.set(revokedSessionKey(id), '1', 'EX', this.env.ACCESS_TOKEN_TTL_SECONDS + 60);
		await pipeline.exec();
	}
}
