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

/** Logs a test user in through the real API and returns their tokens and id. */
export async function loginAs(
	t: TestApp,
	phone: string,
	accountType?: 'BUYER' | 'SHOP_OWNER' | 'RIDER',
) {
	const e164 = `+92${phone.replace(/^0/, '')}`;
	await t.redis.client.del(`otp:resend:${e164}`);
	const allow = (process.env.DEV_OTP_ALLOWLIST ?? '').split(',');
	if (!allow.includes(e164)) process.env.DEV_OTP_ALLOWLIST = [...allow, e164].join(',');
	const req = await request(t.http).post('/v1/auth/otp/request').send({ phone }).expect(200);
	const res = await request(t.http)
		.post('/v1/auth/otp/verify')
		.send({
			requestId: req.body.requestId,
			code: '123456',
			...(accountType ? { accountType } : {}),
		})
		.expect(200);
	return {
		userId: res.body.user.id as string,
		accessToken: res.body.tokens.accessToken as string,
		auth: { Authorization: `Bearer ${res.body.tokens.accessToken as string}` },
	};
}
