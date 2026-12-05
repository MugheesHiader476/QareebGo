/**
 * Attacks on sign-in that the other auth tests do not cover (QA-M07, threat model TH-02, TH-03, TH-05):
 * forged or altered tokens, learning a number's account type without its code, the daily SMS budget
 * breaker, and guessing the staff authenticator code. Each attack is paired with the legitimate case.
 */
import {
	type CryptoKey,
	decodeJwt,
	exportPKCS8,
	generateKeyPair,
	importPKCS8,
	SignJWT,
} from 'jose';
import { generate } from 'otplib';
import argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ISSUER, AUDIENCE_APP } from '../src/auth/token.service.js';
import { ENV } from '../src/config/config.module.js';
import type { Env } from '../src/config/env.js';
import { unescapePem } from '../src/config/load-env.js';
import { ConsoleSmsProvider } from '../src/notifications/sms.provider.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';

const SHOP_PHONE = '03000000002'; // allow-listed → fixed code 123456
const REAL_PHONE = '0301 2345678'; // random code by (console) SMS

describe('sign-in attacks', () => {
	let t: TestApp;
	let sms: ConsoleSmsProvider;
	beforeAll(async () => {
		t = await createTestApp();
		sms = t.app.get(ConsoleSmsProvider);
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(SettingsService).clearCache();
		sms.outbox.length = 0;
	});

	/** Test setup only: clears the resend wait and per-phone counters so one test can ask for several
	 * codes (the limits themselves are covered in auth.test.ts). */
	const requestCode = async (phone: string, ip = '10.0.0.7', status = 200) => {
		const e164 = `+92${phone.replace(/\D/g, '').slice(1)}`;
		await t.redis.client.del(
			`otp:resend:${e164}`,
			`rl:otp:phone10m:${e164}`,
			`rl:otp:phoneday:${e164}`,
		);
		const res = await request(t.http)
			.post('/v1/auth/otp/request')
			.set('X-Forwarded-For', ip)
			.send({ phone });
		expect(res.status).toBe(status);
		return res;
	};
	const verify = (requestId: string, code: string, accountType?: string) =>
		request(t.http).post('/v1/auth/otp/verify').send({ requestId, code, accountType });

	describe('forged and altered access tokens are refused (TH-05)', () => {
		const signWith = async (
			key: CryptoKey | Uint8Array,
			payload: Record<string, unknown>,
			header = {},
		) =>
			new SignJWT(payload)
				.setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', ...header })
				.sign(key as CryptoKey);
		const realKey = () => importPKCS8(unescapePem(process.env.JWT_PRIVATE_KEY_PEM ?? ''), 'EdDSA');

		it('a valid token works; alg:none, a foreign key, another issuer, expiry or an edited payload do not', async () => {
			const req = await requestCode(SHOP_PHONE);
			const login = await verify(req.body.requestId, '123456', 'BUYER').expect(200);
			const good: string = login.body.tokens.accessToken;
			await request(t.http).get('/v1/me').set('Authorization', `Bearer ${good}`).expect(200);

			const claims = decodeJwt(good);
			const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
			const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`;
			const { privateKey: foreign } = await generateKeyPair('EdDSA', { extractable: true });
			expect(await exportPKCS8(foreign)).toContain('PRIVATE KEY'); // a real, different key
			const now = Math.floor(Date.now() / 1000);
			const forged = {
				'alg none': none,
				'foreign key': await signWith(foreign, claims),
				'wrong issuer': await signWith(await realKey(), { ...claims, iss: `${ISSUER}-evil` }),
				'wrong audience': await signWith(await realKey(), { ...claims, aud: 'qareebgo-admin' }),
				expired: await signWith(await realKey(), { ...claims, iat: now - 7200, exp: now - 60 }),
				'edited payload, old signature': `${good.split('.')[0]}.${b64({ ...claims, sub: '00000000-0000-7000-8000-000000000000' })}.${good.split('.')[2]}`,
			};
			for (const [name, token] of Object.entries(forged)) {
				const res = await request(t.http).get('/v1/me').set('Authorization', `Bearer ${token}`);
				expect({ name, status: res.status }).toEqual({ name, status: 401 });
			}
			expect(claims).toMatchObject({ iss: ISSUER, aud: AUDIENCE_APP });
		});
	});

	describe("a wrong code never reveals a number's account type (TH-03, D-082)", () => {
		it('wrong code + wrong type answers exactly like wrong code + right type', async () => {
			const first = await requestCode(SHOP_PHONE);
			await verify(first.body.requestId, '123456', 'SHOP_OWNER').expect(200);

			const a = await requestCode(SHOP_PHONE);
			const rightType = await verify(a.body.requestId, '000000', 'SHOP_OWNER');
			const b = await requestCode(SHOP_PHONE, '10.0.0.8');
			const wrongType = await verify(b.body.requestId, '000000', 'BUYER');

			expect(wrongType.status).toBe(rightType.status);
			expect(wrongType.body.error.code).toBe(rightType.body.error.code);
			expect(JSON.stringify(wrongType.body)).not.toMatch(/SHOP_OWNER|registeredAs|ACCOUNT_TYPE/);
			// Control: with the right code the mismatch is (by design) explained to the owner of the number.
			const c = await requestCode(SHOP_PHONE, '10.0.0.9');
			const mismatch = await verify(c.body.requestId, '123456', 'BUYER');
			expect(mismatch.body.error.code).toBe('ACCOUNT_TYPE_MISMATCH');
		});
	});

	describe('daily SMS budget stops SMS pumping (TH-02)', () => {
		it('when the budget is used up, real numbers get 503 and no SMS is sent; allow-listed test numbers are not charged', async () => {
			const env = t.app.get<Env>(ENV);
			const key = `sms:budget:${new Date().toISOString().slice(0, 10)}`;
			await t.redis.client.set(key, String(env.SMS_DAILY_BUDGET - 1));
			await requestCode(REAL_PHONE, '10.0.1.1'); // the last allowed SMS
			expect(sms.outbox).toHaveLength(1);
			const over = await requestCode(REAL_PHONE.replace('678', '679'), '10.0.1.2', 503);
			expect(over.status).toBe(503);
			expect(over.body.error.code).toBe('SMS_UNAVAILABLE');
			expect(sms.outbox).toHaveLength(1);
			await requestCode(SHOP_PHONE, '10.0.1.3'); // fixed code: no SMS, no charge
		});
	});

	describe('staff authenticator code cannot be guessed (TOTP brute force)', () => {
		it('after 5 wrong codes even the right code is refused (429) for this login attempt', async () => {
			const email = 'guess@qareebgo.test';
			const password = 'correct-horse-battery-staple';
			await t.prisma.adminUser.create({
				data: {
					email,
					fullName: 'Guess Test',
					adminRole: 'OPS',
					passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
				},
			});
			const step1 = await request(t.http)
				.post('/v1/admin/auth/login')
				.send({ email, password })
				.expect(200);
			for (let i = 0; i < 5; i++) {
				const res = await request(t.http)
					.post('/v1/admin/auth/totp')
					.send({ challengeToken: step1.body.challengeToken, code: '000000' });
				expect(res.status).toBe(401);
			}
			const right = await generate({ secret: step1.body.manualKey as string });
			const blocked = await request(t.http)
				.post('/v1/admin/auth/totp')
				.send({ challengeToken: step1.body.challengeToken, code: right });
			expect(blocked.status).toBe(429);
			expect(blocked.body.error.code).toBe('ADMIN_LOCKED');
		});
	});
});
