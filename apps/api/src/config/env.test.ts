import { describe, expect, it } from 'vitest';
import { EnvError, apiDocsEnabled, parseEnv, trustProxyHops } from './env.js';

const base = {
	DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
	REDIS_URL: 'redis://localhost:6379',
	S3_ENDPOINT: 'http://localhost:9000',
	S3_ACCESS_KEY: 'k',
	S3_SECRET_KEY: 'super-secret-prod-key',
	S3_PUBLIC_BUCKET: 'pub',
	S3_PRIVATE_BUCKET: 'priv',
	PUBLIC_ASSET_BASE_URL: 'https://img.example.com',
	JWT_PRIVATE_KEY_PEM: 'private',
	JWT_PUBLIC_KEY_PEM: 'public',
	JWT_KEY_ID: 'k1',
	OTP_HMAC_SECRET: 'x'.repeat(40),
	DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
	CNIC_HMAC_SECRET: 'y'.repeat(40),
};

describe('parseEnv', () => {
	it('accepts a complete development config with defaults', () => {
		const env = parseEnv(base);
		expect(env.PORT).toBe(4000);
		expect(env.NODE_ENV).toBe('development');
		expect(env.PHONE_VERIFICATION).toBe('off');
		expect(apiDocsEnabled(env)).toBe(true);
	});

	it('lists every missing variable by name, never by value', () => {
		try {
			parseEnv({ ...base, DATABASE_URL: undefined, REDIS_URL: 'http://wrong' });
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(EnvError);
			expect((error as Error).message).toMatch(/DATABASE_URL/);
			expect((error as Error).message).toMatch(/REDIS_URL/);
			expect((error as Error).message).not.toMatch(/super-secret/);
		}
	});

	it('accepts Redis over TLS (rediss://, managed Redis in production) and rejects other schemes', () => {
		expect(
			parseEnv({ ...base, REDIS_URL: 'rediss://default:pw@redis.example.com:6379' }).REDIS_URL,
		).toBe('rediss://default:pw@redis.example.com:6379');
		expect(parseEnv({ ...base, REDIS_URL: 'redis://localhost:6379/2' }).REDIS_URL).toMatch(
			/^redis:/,
		);
		for (const bad of ['http://redis.example.com', 'redisx://h:6379', 'localhost:6379'])
			expect(() => parseEnv({ ...base, REDIS_URL: bad })).toThrow(/REDIS_URL/);
	});

	it('rejects an encryption key that is not 32 bytes', () => {
		expect(() => parseEnv({ ...base, DATA_ENCRYPTION_KEY: 'short' })).toThrow(
			/DATA_ENCRYPTION_KEY/,
		);
	});

	it('a real SMS provider needs its settings (D-088)', () => {
		expect(() => parseEnv({ ...base, SMS_PROVIDER: 'twilio' })).toThrow(/TWILIO_ACCOUNT_SID/);
		expect(() =>
			parseEnv({
				...base,
				SMS_PROVIDER: 'http',
				SMS_HTTP_URL: 'http://gw.pk/send?to={to}&msg={text}',
			}),
		).toThrow(/SMS_HTTP_URL/);
		expect(() =>
			parseEnv({
				...base,
				SMS_PROVIDER: 'http',
				SMS_HTTP_URL: 'https://gw.pk/send?k={key}&to={to}&m={text}',
			}),
		).toThrow(/SMS_HTTP_API_KEY/);
		const ok = parseEnv({
			...base,
			SMS_PROVIDER: 'http',
			SMS_HTTP_URL: 'https://gw.pk/send?k={key}&to={to}&m={text}',
			SMS_HTTP_API_KEY: 'k',
		});
		expect(ok.SMS_PROVIDER).toBe('http');
	});

	it('blocks development shortcuts and placeholder secrets in production', () => {
		const prod = { ...base, NODE_ENV: 'production', SMS_PROVIDER: 'console' };
		expect(() => parseEnv({ ...base, PHONE_VERIFICATION: 'sms' })).toThrow(/PHONE_VERIFICATION/);
		expect(() => parseEnv({ ...prod, DEV_ANY_LOCATION: 'true' })).toThrow(/DEV_ANY_LOCATION/);
		expect(() =>
			parseEnv({ ...prod, OTP_HMAC_SECRET: 'replace-me-with-32-random-bytes-xxxx' }),
		).toThrow(/OTP_HMAC_SECRET/);
		expect(() => parseEnv(prod)).toThrow(/SMS_PROVIDER/);
	});

	it('proxy hops: 0 (ignore X-Forwarded-For) unless set; production must set it', () => {
		expect(trustProxyHops(parseEnv(base))).toBe(0);
		expect(trustProxyHops(parseEnv({ ...base, TRUST_PROXY_HOPS: '2' }))).toBe(2);
		expect(() => parseEnv({ ...base, TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
		const prod = { ...base, NODE_ENV: 'production' };
		expect(() => parseEnv(prod)).toThrow(/TRUST_PROXY_HOPS/);
		expect(() => parseEnv({ ...prod, TRUST_PROXY_HOPS: '2' })).not.toThrow(/TRUST_PROXY_HOPS/);
	});

	it('API docs are off in production unless enabled', () => {
		const env = { ...base, NODE_ENV: 'production' as const };
		expect(apiDocsEnabled({ ...parseEnv(base), ...env })).toBe(false);
		expect(apiDocsEnabled({ ...parseEnv(base), ...env, API_DOCS_ENABLED: true })).toBe(true);
	});
});
