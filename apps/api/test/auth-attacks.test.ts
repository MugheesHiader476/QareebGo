/**
 * Attacks on sign-in that the other auth tests do not cover (QA-M07, threat model TH-02, TH-03, TH-05):
 * forged or altered tokens, learning whether a number is registered (or its account type) without its
 * password, timing differences, SMS pumping (sign-in sends no SMS at all — D-089) and guessing the staff
 * authenticator code. Each attack is paired with the legitimate case.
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
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ISSUER, AUDIENCE_APP } from '../src/auth/token.service.js';
import { unescapePem } from '../src/config/load-env.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs, nextTestIp, TEST_PASSWORD } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';

const SHOP_PHONE = '03000000002';
const UNKNOWN_PHONE = '0301 2345678';

describe('sign-in attacks', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(SettingsService).clearCache();
	});

	const login = (phone: string, password: string, accountType?: string) =>
		request(t.http)
			.post('/v1/auth/login')
			.set('X-Forwarded-For', nextTestIp())
			.send({ phone, password, ...(accountType ? { accountType } : {}) });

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
			const good = (await loginAs(t, SHOP_PHONE, 'BUYER')).accessToken;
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

	describe('a wrong password never reveals whether a number exists or its type (TH-03, D-082)', () => {
		it('unknown number, wrong password and wrong password + wrong type all answer the same', async () => {
			await loginAs(t, SHOP_PHONE, 'SHOP_OWNER');
			const answers = [
				await login(UNKNOWN_PHONE, 'wrong-pass-1'),
				await login(SHOP_PHONE, 'wrong-pass-1', 'SHOP_OWNER'),
				await login(SHOP_PHONE, 'wrong-pass-1', 'BUYER'),
			];
			for (const a of answers) {
				expect(a.status).toBe(401);
				expect(a.body.error).toMatchObject({
					code: 'INVALID_CREDENTIALS',
					message: answers[0]!.body.error.message,
				});
				expect(JSON.stringify(a.body)).not.toMatch(/SHOP_OWNER|registeredAs|ACCOUNT_TYPE/);
			}
			// Control: with the right password the mismatch is (by design) explained to the owner of the number.
			const mismatch = await login(SHOP_PHONE, TEST_PASSWORD, 'BUYER');
			expect(mismatch.body.error.code).toBe('ACCOUNT_TYPE_MISMATCH');
		});

		it('an unknown number costs the same password work as a known one (no timing oracle)', async () => {
			await loginAs(t, SHOP_PHONE, 'SHOP_OWNER');
			const median = async (phone: string) => {
				const times: number[] = [];
				for (let i = 0; i < 4; i++) {
					await t.redis.client.del('login:fail:day:+923000000002', 'login:fail:day:+923012345678');
					const start = performance.now();
					await login(phone, 'wrong-pass-1').expect(401);
					times.push(performance.now() - start);
				}
				return times.sort((x, y) => x - y)[2]!;
			};
			const known = await median(SHOP_PHONE);
			const unknown = await median(UNKNOWN_PHONE);
			// Both run one argon2id check (tens of ms); without the dummy hash an unknown number answers in ~1 ms.
			expect(unknown).toBeGreaterThan(known * 0.5);
		});
	});

	describe('sign-in sends no SMS, so there is nothing to pump (TH-02, D-089)', () => {
		it('sign-up, login and password reset never send an SMS', async () => {
			const me = await loginAs(t, SHOP_PHONE, 'SHOP_OWNER');
			await login(SHOP_PHONE, TEST_PASSWORD).expect(200);
			await login(UNKNOWN_PHONE, 'wrong-pass-1').expect(401);
			await request(t.http)
				.post('/v1/auth/password/reset')
				.set('X-Forwarded-For', nextTestIp())
				.send({ phone: SHOP_PHONE, code: 'AAAA-BBBB-CCCC-DDDD', newPassword: 'new-pass-2027' })
				.expect(400);
			expect(me.userId).toBeTruthy();
			// There is no SMS sender in the app at all (D-089): nothing can be pumped.
			const providers = [...t.app.get(ModulesContainer).values()].flatMap((mod) =>
				[...mod.providers.keys()].map((k) => (typeof k === 'function' ? k.name : String(k))),
			);
			expect(providers.filter((n) => /sms|twilio/i.test(n))).toEqual([]);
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
