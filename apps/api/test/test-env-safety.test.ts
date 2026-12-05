/**
 * Tests must never reach real outside services or non-test data, whatever the developer's .env
 * says (test/setup-env.ts forces the safe values). Added by QA-M00 (BUG-M00-002).
 */
import { AnthropicCategoryLlm } from '../src/catalog/llm/category-llm.js';
import { parseEnv } from '../src/config/env.js';
import { requireSafeTestDbUrl } from './helpers/test-db.js';

describe('test environment safety', () => {
	it('uses the local TEST database and a separate Redis db', () => {
		const db = new URL(process.env.DATABASE_URL ?? '');
		expect(process.env.DATABASE_URL).toBe(process.env.DATABASE_TEST_URL);
		expect(['127.0.0.1', 'localhost', '[::1]']).toContain(db.hostname);
		expect(db.pathname).toMatch(/_test$/);
		expect(process.env.REDIS_URL).toMatch(/\/15$/);
		expect(process.env.NODE_ENV).toBe('test');
	});

	it('turns every outside service off', () => {
		const env = parseEnv(process.env);
		expect(env.PUSH_PROVIDER).toBe('console');
		expect(env.SMS_PROVIDER).toBe('console');
		expect(env.LLM_PROVIDER).toBe('none');
		expect(env.ANTHROPIC_API_KEY ?? '').toBe('');
		expect(env.SENTRY_DSN ?? '').toBe('');
	});

	it('only accepts a local *_test database (checked before migrations run)', () => {
		const ok = 'postgresql://u:p@127.0.0.1:54320/qareebgo_test';
		expect(requireSafeTestDbUrl(ok)).toBe(ok);
		expect(requireSafeTestDbUrl('postgresql://u:p@localhost/x_test')).toContain('x_test');
		for (const bad of [
			undefined,
			'',
			'postgresql://u:p@db.example.com:5432/qareebgo_test', // remote
			'postgresql://u:p@127.0.0.1:54320/qareebgo', // dev database
			'postgresql://u:p@127.0.0.1:54320/qareebgo_test_copy', // name must END in _test
			'postgresql://u:p@127.0.0.1.example.com/qareebgo_test', // look-alike host
		]) {
			expect(() => requireSafeTestDbUrl(bad)).toThrow(/DATABASE_TEST_URL/);
		}
	});

	it('cannot call the Claude API for category suggestions', () => {
		expect(new AnthropicCategoryLlm(parseEnv(process.env)).enabled).toBe(false);
	});
});
