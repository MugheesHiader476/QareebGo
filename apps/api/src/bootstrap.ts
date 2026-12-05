/**
 * Applies HTTP-level settings to the Nest app. Shared by main.ts and the integration tests,
 * so tests exercise exactly what production runs.
 */
import { RequestMethod, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/http-exception.filter.js';
import { ENV } from './config/config.module.js';
import { apiDocsEnabled, type Env, trustProxyHops } from './config/env.js';
import { RealtimeService } from './realtime/realtime.service.js';

export const API_PREFIX = 'v1';

export function configureApp(app: NestExpressApplication): INestApplication {
	const env = app.get<Env>(ENV);
	app.useLogger(app.get(Logger));
	// Client IP for rate limits: trust exactly as many X-Forwarded-For hops as there are proxies.
	app.set('trust proxy', trustProxyHops(env));
	app.disable('x-powered-by');
	// No automatic ETag/304 on API answers: phones' HTTP caches then send If-None-Match and the
	// app received an empty 304 ("Something went wrong"). Routes that want caching (the category
	// tree) set their own ETag. Private JSON is never stored by caches either (docs/plan/13 §2).
	app.set('etag', false);
	app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
		res.setHeader('Cache-Control', 'no-store');
		next();
	});
	// Uploads go straight to file storage, so request bodies stay small (docs/plan/13 §2).
	app.useBodyParser('json', { limit: '100kb' });
	app.use(
		helmet({
			contentSecurityPolicy: apiDocsEnabled(env) ? false : undefined,
			crossOriginResourcePolicy: { policy: 'same-site' },
		}),
	);
	// Only the staff admin panel calls the API from a browser; the Android app does not need CORS.
	app.enableCors({
		origin: env.CORS_ORIGINS.length ? env.CORS_ORIGINS : false,
		credentials: false,
		exposedHeaders: ['X-Request-Id', 'Retry-After'],
	});
	app.setGlobalPrefix(API_PREFIX, {
		exclude: [
			{ path: 'health/live', method: RequestMethod.GET },
			{ path: 'health/ready', method: RequestMethod.GET },
		],
	});
	app.useGlobalFilters(new AllExceptionsFilter());
	// Live order updates for the app (Socket.IO namespace /rt) on the same port.
	app.get(RealtimeService).attach(app.getHttpServer());
	app.enableShutdownHooks();

	if (apiDocsEnabled(env)) {
		SwaggerModule.setup('docs', app, openApiDocument(app), {
			jsonDocumentUrl: 'docs/openapi.json',
		});
	}
	return app;
}

/** The OpenAPI document of a configured app (served at /docs/openapi.json; `pnpm openapi` writes it). */
export function openApiDocument(app: INestApplication): OpenAPIObject {
	const config = new DocumentBuilder()
		.setTitle('QareebGo API')
		.setDescription(
			'District marketplace API. Money is integer paisa; times are UTC; errors use { error: { code, message } }.',
		)
		.setVersion('1')
		.addBearerAuth()
		.build();
	return SwaggerModule.createDocument(app, config);
}
