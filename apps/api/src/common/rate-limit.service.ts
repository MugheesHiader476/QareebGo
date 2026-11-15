/**
 * Simple Redis rate limits (fixed windows). Shared by every API process, so limits hold
 * no matter which server handles the request (docs/plan/13 §2).
 */
import { Global, Injectable, Module } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';
import { AppError } from './app-error.js';

export type RateLimitResult = { allowed: boolean; count: number; retryAfterSeconds: number };

@Injectable()
export class RateLimitService {
	constructor(private readonly redis: RedisService) {}

	/** Counts one hit against `key`; `allowed` is false once more than `limit` hits fall in the window. */
	async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
		const redisKey = `rl:${key}`;
		// One round trip: count the hit, start the window on the first hit only, read time left.
		const results = (await this.redis.client
			.multi()
			.incr(redisKey)
			.expire(redisKey, windowSeconds, 'NX')
			.ttl(redisKey)
			.exec()) as [Error | null, number][];
		const count = results[0]?.[1] ?? 0;
		const ttl = results[2]?.[1] ?? -1;
		return {
			allowed: count <= limit,
			count,
			retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
		};
	}

	/** Like `hit`, but throws 429 RATE_LIMITED when over the limit. */
	async consume(key: string, limit: number, windowSeconds: number): Promise<void> {
		const result = await this.hit(key, limit, windowSeconds);
		if (!result.allowed) throw AppError.tooManyRequests(result.retryAfterSeconds);
	}
}

@Global()
@Module({ providers: [RateLimitService], exports: [RateLimitService] })
export class RateLimitModule {}
