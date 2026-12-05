/** Once per test run: bring the test database schema up to date (migrations only, no seed). */
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { requireSafeTestDbUrl } from './helpers/test-db.js';

export default function setup(): void {
	if (existsSync('.env')) process.loadEnvFile('.env');
	// Checked here too: this runs BEFORE setup-env and migrates whatever database it is given.
	const url = requireSafeTestDbUrl(process.env.DATABASE_TEST_URL);
	execSync('pnpm exec prisma migrate deploy', {
		stdio: 'pipe',
		env: { ...process.env, DATABASE_URL: url },
	});
}
