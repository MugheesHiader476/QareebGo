import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { loggerParams } from './common/logging.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { HealthModule } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.service.js';
import { RedisModule } from './redis/redis.service.js';

@Module({
	imports: [
		ConfigModule,
		LoggerModule.forRootAsync({ inject: [ENV], useFactory: (env: Env) => loggerParams(env) }),
		PrismaModule,
		RedisModule,
		HealthModule,
	],
})
export class AppModule {}
