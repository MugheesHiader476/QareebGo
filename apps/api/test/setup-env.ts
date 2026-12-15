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
// Never reach real services from tests, whatever the developer's .env says (e.g. PUSH_PROVIDER=fcm).
process.env.PUSH_PROVIDER = 'console';
// Alert email only ever goes to the local mail catcher (Mailpit from infra:up), never a real server (D-117).
process.env.MAIL_PROVIDER = 'smtp';
process.env.SMTP_URL = `smtp://127.0.0.1:${process.env.MAIL_SMTP_PORT ?? '1025'}`;
process.env.ADMIN_PUBLIC_URL = 'http://127.0.0.1:3100';
process.env.LLM_PROVIDER = 'none'; // no paid Claude calls with product text
process.env.ANTHROPIC_API_KEY = '';
process.env.SENTRY_DSN = ''; // test errors must not reach error monitoring
process.env.DEV_ANY_LOCATION = 'false'; // service-area tests need the real boundary
// Sign-in is phone + password (D-089): test helpers sign up synthetic numbers with a test password.
