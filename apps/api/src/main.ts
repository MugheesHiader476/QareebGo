/** HTTP API entry point. Background jobs run in a separate process (src/worker.ts). */
import 'reflect-metadata';
import { loadLocalEnv } from './config/load-env.js';
import { initSentry } from './common/sentry.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { ENV } from './config/config.module.js';
import { Logger } from '@nestjs/common';
import { type Env, phoneReachabilityWarnings } from './config/env.js';

async function main(): Promise<void> {
	loadLocalEnv();
	initSentry('api');
	const app = await NestFactory.create<NestExpressApplication>(AppModule, {
		bufferLogs: true,
		bodyParser: false,
	});
	configureApp(app);
	const env = app.get<Env>(ENV);
	for (const warning of phoneReachabilityWarnings(env)) new Logger('Config').warn(warning);
	await app.listen(env.PORT, env.HOST);
}

void main();
