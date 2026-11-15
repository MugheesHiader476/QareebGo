/** Infrastructure shared by the API process and the worker process. */
import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { loggerParams } from './common/logging.js';
import { RateLimitModule } from './common/rate-limit.service.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { EventsModule } from './events/events.module.js';
import { SmsModule } from './notifications/sms.provider.js';
import { PrismaModule } from './prisma/prisma.service.js';
import { QueueModule } from './queue/queue.service.js';
import { RedisModule } from './redis/redis.service.js';
import { SettingsModule } from './settings/settings.service.js';

@Module({
	imports: [
		ConfigModule,
		LoggerModule.forRootAsync({ inject: [ENV], useFactory: (env: Env) => loggerParams(env) }),
		PrismaModule,
		RedisModule,
		QueueModule,
		EventsModule,
		SettingsModule,
		RateLimitModule,
		SmsModule,
	],
	exports: [
		ConfigModule,
		PrismaModule,
		RedisModule,
		QueueModule,
		EventsModule,
		SettingsModule,
		RateLimitModule,
		SmsModule,
	],
})
export class CoreModule {}
