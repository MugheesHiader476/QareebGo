import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 does not load .env automatically. Local development reads apps/api/.env;
// CI and production pass real environment variables.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
	schema: 'prisma/schema.prisma',
	migrations: {
		path: 'prisma/migrations',
		seed: 'tsx prisma/seed.ts',
	},
	datasource: {
		url: env('DATABASE_URL'),
		shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
	},
});
