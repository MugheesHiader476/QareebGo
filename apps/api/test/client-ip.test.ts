/**
 * The client IP used for rate limits must come from the right place (docs/plan/13 §2):
 * with no proxy in front, X-Forwarded-For is ignored (anyone can fake it); behind N proxies,
 * the address N hops back is used — never the left-most value, which the client controls.
 */
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';

async function appWithProxyHops(hops: string): Promise<TestApp> {
	const previous = process.env.TRUST_PROXY_HOPS;
	process.env.TRUST_PROXY_HOPS = hops;
	try {
		const t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		return t;
	} finally {
		process.env.TRUST_PROXY_HOPS = previous;
	}
}

const requestCode = (t: TestApp, phone: string, forwardedFor: string) =>
	request(t.http)
		.post('/v1/auth/register')
		.set('X-Forwarded-For', forwardedFor)
		.send({ phone, password: 'test-pass-word-2026', accountType: 'BUYER' });

describe('client IP behind proxies', () => {
	let t: TestApp | undefined;
	afterEach(async () => {
		await t?.close();
		t = undefined;
	});

	it('with no proxy, a faked X-Forwarded-For cannot dodge the per-IP limit', async () => {
		t = await appWithProxyHops('0');
		for (let i = 0; i < 10; i += 1) {
			await requestCode(t, `0301${String(2000000 + i)}`, `203.0.113.${i + 1}`).expect(201);
		}
		const res = await requestCode(t, '03012999999', '198.51.100.77').expect(429);
		expect(res.body.error.code).toBe('RATE_LIMITED');
		expect(await t.redis.client.keys('rl:register:ip:203.0.113.*')).toEqual([]);
	});

	it('behind one proxy, the address that proxy saw is used, not one the client wrote', async () => {
		t = await appWithProxyHops('1');
		await requestCode(t, '03013000001', '6.6.6.6, 10.20.30.40').expect(201);
		expect(await t.redis.client.exists('rl:register:ip:10.20.30.40')).toBe(1);
		expect(await t.redis.client.exists('rl:register:ip:6.6.6.6')).toBe(0);
	});
});
