/** Background worker entry point: `pnpm --filter @qareebgo/api worker` (after build). */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { loadLocalEnv } from './config/load-env.js';
import { initSentry } from './common/sentry.js';
import { CoreModule } from './core.module.js';
import { FEATURE_MODULES } from './features.js';
import { MaintenanceService } from './worker/maintenance.service.js';
import { WorkerService } from './worker/worker.service.js';

@Module({
	imports: [CoreModule, ...FEATURE_MODULES],
	providers: [MaintenanceService, WorkerService],
})
export class WorkerModule {}

async function main(): Promise<void> {
	loadLocalEnv();
	initSentry('worker');
	const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
	app.useLogger(app.get(Logger));
	app.enableShutdownHooks();
}

void main();
