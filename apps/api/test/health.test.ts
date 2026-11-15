import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app.js';

describe('health and error shape', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());

	it('GET /health/live', async () => {
		const res = await request(t.http).get('/health/live').expect(200);
		expect(res.body).toEqual({ status: 'ok' });
	});

	it('GET /health/ready checks database and Redis', async () => {
		const res = await request(t.http).get('/health/ready').expect(200);
		expect(res.body).toEqual({ status: 'ok', database: true, redis: true });
	});

	it('unknown routes use the standard error shape with a request id', async () => {
		const res = await request(t.http).get('/v1/does-not-exist').expect(404);
		expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: 'Not found.' });
		expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
	});

	it('keeps a safe incoming request id and replaces an unsafe one', async () => {
		const ok = await request(t.http).get('/health/live').set('X-Request-Id', 'abcdef12-trace');
		expect(ok.headers['x-request-id']).toBe('abcdef12-trace');
		const bad = await request(t.http).get('/health/live').set('X-Request-Id', '<script>');
		expect(bad.headers['x-request-id']).not.toBe('<script>');
	});

	it('sets security headers and hides the framework', async () => {
		const res = await request(t.http).get('/health/live');
		expect(res.headers['x-powered-by']).toBeUndefined();
		expect(res.headers['strict-transport-security']).toBeDefined();
		expect(res.headers['x-content-type-options']).toBe('nosniff');
	});

	it('rejects oversized JSON bodies', async () => {
		const big = { data: 'x'.repeat(200_000) };
		const res = await request(t.http).post('/v1/anything').send(big);
		expect(res.status).toBe(413);
		expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
	});

	it('serves the OpenAPI document', async () => {
		const res = await request(t.http).get('/docs/openapi.json').expect(200);
		expect(res.body.info.title).toBe('QareebGo API');
	});
});
