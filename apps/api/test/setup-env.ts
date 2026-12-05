/**
 * Runs before every test file: point the API at the TEST database and a separate Redis db,
 * so tests never touch development data.
 */
import { existsSync } from 'node:fs';
import { requireSafeTestDbUrl } from './helpers/test-db.js';

if (existsSync('.env')) process.loadEnvFile('.env');

process.env.DATABASE_URL = requireSafeTestDbUrl(process.env.DATABASE_TEST_URL);
process.env.REDIS_URL =
	(process.env.REDIS_URL ?? 'redis://127.0.0.1:63790').replace(/\/\d+$/, '') + '/15';
process.env.NODE_ENV = 'test';
// Tests upload from this computer, so signed links point at the local storage port.
process.env.S3_PUBLIC_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000';
process.env.PUBLIC_ASSET_BASE_URL = `${process.env.S3_PUBLIC_ENDPOINT}/${process.env.S3_PUBLIC_BUCKET ?? 'qareebgo-public'}`;
// Tests act like one proxy is in front of the API, so they can choose the client IP with X-Forwarded-For.
process.env.TRUST_PROXY_HOPS = '1';
process.env.LOG_LEVEL = 'silent';
process.env.LOG_PRETTY = 'false';
process.env.DEV_FIXED_OTP = '123456';
// Never reach real services from tests, whatever the developer's .env says (e.g. PUSH_PROVIDER=fcm).
process.env.PUSH_PROVIDER = 'console';
process.env.SMS_PROVIDER = 'console';
process.env.LLM_PROVIDER = 'none'; // no paid Claude calls with product text
process.env.ANTHROPIC_API_KEY = '';
process.env.SENTRY_DSN = ''; // test errors must not reach error monitoring
process.env.DEV_ANY_LOCATION = 'false'; // service-area tests need the real boundary
// Test phones get the fixed code: 0300 0000001-2 and 0300 1110001-9.
process.env.DEV_OTP_ALLOWLIST = [
	'+923000000001',
	'+923000000002',
	...Array.from({ length: 9 }, (_, i) => `+92300111000${i + 1}`),
	// Riders (M4 tests): 0300 2220001-0040 and 0300 2229999.
	...Array.from({ length: 40 }, (_, i) => `+9230022200${String(i + 1).padStart(2, '0')}`),
	'+923002229999',
].join(',');
