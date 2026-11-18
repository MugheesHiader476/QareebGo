/** Builds the real AppModule with the production HTTP settings, for integration tests. */
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { RedisService } from '../../src/redis/redis.service.js';

export type TestApp = {
	app: INestApplication;
	http: ReturnType<INestApplication['getHttpServer']>;
	prisma: PrismaService;
	redis: RedisService;
	close: () => Promise<void>;
};

/** `override` swaps providers, e.g. a fake AI: (b) => b.overrideProvider(CategoryLlm).useValue(fake). */
export async function createTestApp(
	override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<TestApp> {
	const moduleRef = await override(Test.createTestingModule({ imports: [AppModule] })).compile();
	const app = moduleRef.createNestApplication<NestExpressApplication>({
		bodyParser: false,
		logger: false,
	});
	configureApp(app);
	await app.init();
	return {
		app,
		http: app.getHttpServer(),
		prisma: app.get(PrismaService),
		redis: app.get(RedisService),
		close: () => app.close(),
	};
}
