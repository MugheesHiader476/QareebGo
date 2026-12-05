/**
 * Tests migrate, wipe and rewrite data, so they may only ever touch a LOCAL database whose name
 * ends in `_test`. Used by global-setup (which migrates before any test runs) and setup-env.
 */
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

export function requireSafeTestDbUrl(url: string | undefined): string {
	if (!url) throw new Error('DATABASE_TEST_URL must be set for tests (see apps/api/.env.example)');
	const parsed = new URL(url);
	if (!LOCAL_HOSTS.includes(parsed.hostname) || !parsed.pathname.endsWith('_test')) {
		throw new Error('DATABASE_TEST_URL must point at a local database whose name ends in _test');
	}
	return url;
}
