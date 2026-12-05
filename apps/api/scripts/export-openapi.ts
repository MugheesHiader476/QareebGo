/**
 * Writes the API's OpenAPI document — the same one the API serves at /docs/openapi.json.
 *   pnpm --filter @qareebgo/api build
 *   pnpm --filter @qareebgo/api openapi                      (prints it)
 *   pnpm --filter @qareebgo/api openapi -- --out openapi.json
 * It boots the BUILT app (dist/): Nest's dependency injection needs decorator metadata, which tsx
 * does not emit. Like the API itself it needs the local database and Redis (pnpm infra:up).
 */
import 'reflect-metadata';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

const dist = (file: string) => fileURLToPath(new URL(`../dist/src/${file}`, import.meta.url));
if (!existsSync(dist('app.module.js'))) {
	console.error('Build the API first: pnpm --filter @qareebgo/api build');
	process.exit(1);
}
const load = (file: string) => import(pathToFileURL(dist(file)).href);
const { AppModule } = (await load('app.module.js')) as { AppModule: new () => unknown };
const { configureApp, openApiDocument } = (await load(
	'bootstrap.js',
)) as typeof import('../src/bootstrap.js');

const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'] });
configureApp(app);
const json = JSON.stringify(openApiDocument(app), null, 2);
await app.close();

const argv = process.argv.slice(2);
const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : undefined;
if (out) {
	writeFileSync(out, json + '\n');
	console.error(`OpenAPI document written to ${out}`);
} else {
	process.stdout.write(json + '\n');
}
