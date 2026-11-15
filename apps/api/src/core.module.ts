/** Infrastructure shared by the API process and the worker process. */
import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { loggerParams } from './common/logging.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { EventsModule } from './events/events.module.js';
import { PrismaModule } from './prisma/prisma.service.js';
import { QueueModule } from './queue/queue.service.js';
import { RedisModule } from './redis/redis.service.js';

@Module({
	imports: [
		ConfigModule,
		LoggerModule.forRootAsync({ inject: [ENV], useFactory: (env: Env) => loggerParams(env) }),
		PrismaModule,
		RedisModule,
		QueueModule,
		EventsModule,
	],
	exports: [ConfigModule, PrismaModule, RedisModule, QueueModule, EventsModule],
})
export class CoreModule {}
