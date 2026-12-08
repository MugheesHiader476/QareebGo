/**
 * Cross-tenant test helper (CLAUDE.md rule 5): every endpoint that touches user-owned data
 * gets a test proving another user gets 404 — not 403 (which would confirm the id exists),
 * and never the data.
 */
import request from 'supertest';
import { expect } from 'vitest';
import type { TestApp } from './app.js';

type Method = 'get' | 'patch' | 'put' | 'post' | 'delete';

export async function expectNotYours(
	t: TestApp,
	method: Method,
	path: string,
	intruderAccessToken: string,
	body?: object,
): Promise<void> {
	let req = request(t.http)[method](path).set('Authorization', `Bearer ${intruderAccessToken}`);
	if (body) req = req.send(body);
	const res = await req;
	expect(res.status, `${method.toUpperCase()} ${path} must be 404 for another user`).toBe(404);
	expect(res.body.error?.code).toMatch(/NOT_FOUND$/);
}

/** Test-only password for synthetic accounts (D-089: phone + password, no SMS). */
export const TEST_PASSWORD = 'test-pass-word-2026';
let ipCounter = 0;
/** A distinct client IP per call (tests trust one proxy hop), so per-IP sign-up limits do not throttle the suite. */
export const nextTestIp = () => `10.77.${(++ipCounter >> 8) & 255}.${ipCounter & 255}`;

/** Signs up (or, if the number exists, logs in) through the real API and returns its tokens. */
export async function loginAs(
	t: TestApp,
	phone: string,
	accountType?: 'BUYER' | 'SHOP_OWNER' | 'RIDER',
) {
	const reg = await request(t.http)
		.post('/v1/auth/register')
		.set('X-Forwarded-For', nextTestIp())
		.send({ phone, password: TEST_PASSWORD, accountType: accountType ?? 'BUYER' });
	const res =
		reg.status === 201
			? reg
			: await request(t.http)
					.post('/v1/auth/login')
					.set('X-Forwarded-For', nextTestIp())
					.send({ phone, password: TEST_PASSWORD, ...(accountType ? { accountType } : {}) })
					.expect(200);
	return {
		userId: res.body.user.id as string,
		accessToken: res.body.tokens.accessToken as string,
		auth: { Authorization: `Bearer ${res.body.tokens.accessToken as string}` },
	};
}
