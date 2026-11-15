/**
 * Load-balancer health checks (docs/plan/06 §2 Health, 14 §3).
 *   /health/live  — the process is up (no dependencies checked)
 *   /health/ready — the database and Redis answer; the load balancer only sends traffic when OK
 */
import { Controller, Get, HttpCode, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppError } from '../common/app-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { Public } from '../auth/public.decorator.js';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
	constructor(
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
	) {}

	@Get('live')
	@HttpCode(200)
	live() {
		return { status: 'ok' };
	}

	@Get('ready')
	async ready() {
		const [database, redis] = await Promise.all([
			this.prisma.$queryRaw`SELECT 1`.then(
				() => true,
				() => false,
			),
			this.redis.ping().catch(() => false),
		]);
		if (!database || !redis) {
			throw new AppError(503, 'NOT_READY', 'Service is starting or a dependency is down.', {
				database,
				redis,
			});
		}
		return { status: 'ok', database, redis };
	}
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
