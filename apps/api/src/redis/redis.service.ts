/**
 * Redis: login codes, rate limits, cache, rider live locations, job queues (docs/plan/02 §1).
 * Redis is never the only copy of order or money data (docs/plan/14 §5).
 */
import { Global, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

/** redis://[:password@]host:port[/db] → ioredis options (BullMQ needs options, not a URL). */
export function redisOptionsFromUrl(url: string): RedisOptions {
	const parsed = new URL(url);
	return {
		host: parsed.hostname,
		port: Number(parsed.port || 6379),
		username: parsed.username || undefined,
		password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
		db: parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0,
		tls: parsed.protocol === 'rediss:' ? {} : undefined,
	};
}

@Injectable()
export class RedisService implements OnModuleDestroy {
	/** General-purpose client (commands, rate limits, cache). */
	readonly client: Redis;
	readonly options: RedisOptions;
	/** Connection settings for BullMQ queues and workers (BullMQ 6 accepts the URL directly). */
	readonly bullConnection: { url: string };

	constructor(@InjectEnv() env: Env) {
		this.options = redisOptionsFromUrl(env.REDIS_URL);
		this.bullConnection = { url: env.REDIS_URL };
		this.client = new Redis({ ...this.options, lazyConnect: false, maxRetriesPerRequest: 3 });
	}

	async ping(): Promise<boolean> {
		return (await this.client.ping()) === 'PONG';
	}

	async onModuleDestroy(): Promise<void> {
		await this.client.quit().catch(() => undefined);
	}
}

@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
