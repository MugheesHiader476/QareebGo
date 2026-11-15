/** Once per test run: bring the test database schema up to date (migrations only, no seed). */
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export default function setup(): void {
	if (existsSync('.env')) process.loadEnvFile('.env');
	const url = process.env.DATABASE_TEST_URL;
	if (!url) throw new Error('DATABASE_TEST_URL must be set for tests');
	execSync('pnpm exec prisma migrate deploy', {
		stdio: 'pipe',
		env: { ...process.env, DATABASE_URL: url },
	});
}
