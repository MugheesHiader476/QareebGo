import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConsoleSmsProvider } from '../src/notifications/sms.provider.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { TokenService } from '../src/auth/token.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';

const TEST_PHONE = '03000000001'; // allow-listed → fixed code 123456, no SMS
const REAL_PHONE = '0301 2345678'; // gets a random code by (console) SMS

describe('phone login (OTP) and tokens', () => {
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

	const requestCode = (phone: string, ip = '10.0.0.1') =>
		request(t.http).post('/v1/auth/otp/request').set('X-Forwarded-For', ip).send({ phone });

	/** Logs in fully. Clears the 60-second resend wait so one test can log in several times. */
	const login = async (phone = TEST_PHONE) => {
		await t.redis.client.del('otp:resend:+923000000001');
		const req = await requestCode(phone).expect(200);
		const res = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({
				requestId: req.body.requestId,
				code: '123456',
				device: { platform: 'android', appVersion: '0.1.0' },
			})
			.expect(200);
		return res.body as {
			tokens: { accessToken: string; refreshToken: string };
			user: { id: string };
			isNewUser: boolean;
		};
	};

	it('first login creates a buyer account; second login finds it', async () => {
		const first = await login();
		expect(first.isNewUser).toBe(true);
		expect(first.user).toMatchObject({
			phone: '+923000000001',
			roles: ['BUYER'],
			capabilities: ['buyer'],
			needsProfile: true,
			preferredLang: 'ur',
		});
		expect(first.tokens.accessToken).toBeTruthy();
		const second = await login();
		expect(second.isNewUser).toBe(false);
		expect(second.user.id).toBe(first.user.id);
		// The new user was announced through the outbox in the same transaction.
		expect(await t.prisma.outboxEvent.count({ where: { eventType: 'user.registered' } })).toBe(1);
	});

	it('a real number gets a random code by SMS; the code is never stored in plain text', async () => {
		const res = await requestCode(REAL_PHONE).expect(200);
		expect(res.body).toMatchObject({ resendAfterSec: 60, expiresInSec: 300 });
		expect(sms.outbox).toHaveLength(1);
		const code = /code: (\d{6})/.exec(sms.outbox[0]?.text ?? '')?.[1];
		expect(code).toMatch(/^\d{6}$/);
		const stored = await t.redis.client.get(`otp:req:${res.body.requestId}`);
		expect(stored).not.toContain(code);

		const ok = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: res.body.requestId, code })
			.expect(200);
		expect(ok.body.user.phone).toBe('+923012345678');
	});

	it('rejects invalid phone numbers with a clear validation error', async () => {
		const res = await requestCode('12345').expect(400);
		expect(res.body.error.code).toBe('VALIDATION_FAILED');
		expect(res.body.error.details[0].message).toMatch(/Pakistani mobile/);
	});

	it('wrong code: tells you how many tries are left, then locks after 5', async () => {
		const { body } = await requestCode(TEST_PHONE).expect(200);
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			const res = await request(t.http)
				.post('/v1/auth/otp/verify')
				.send({ requestId: body.requestId, code: '000000' })
				.expect(400);
			expect(res.body.error).toMatchObject({
				code: 'OTP_INVALID',
				details: { attemptsLeft: 5 - attempt },
			});
		}
		const locked = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: body.requestId, code: '000000' })
			.expect(429);
		expect(locked.body.error.code).toBe('OTP_LOCKED');
		// Even the right code no longer works — the code is destroyed and the request stays locked.
		const after = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: body.requestId, code: '123456' })
			.expect(429);
		expect(after.body.error.code).toBe('OTP_LOCKED');
	});

	it('parallel wrong guesses cannot get more than 5 tries at one code', async () => {
		const { body } = await requestCode(TEST_PHONE).expect(200);
		const guesses = await Promise.all(
			Array.from({ length: 20 }, (_, i) =>
				request(t.http)
					.post('/v1/auth/otp/verify')
					.send({ requestId: body.requestId, code: String(100000 + i) }),
			),
		);
		const codes = guesses.map((res) => res.body.error?.code as string);
		// Only 5 guesses are ever compared: 4 say "wrong", the 5th and every later one say "locked".
		expect(codes.filter((c) => c === 'OTP_INVALID')).toHaveLength(4);
		expect(codes.filter((c) => c === 'OTP_LOCKED')).toHaveLength(16);
		const after = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: body.requestId, code: '123456' })
			.expect(429);
		expect(after.body.error.code).toBe('OTP_LOCKED');
	});

	it('the right code still works on the 5th try', async () => {
		const { body } = await requestCode(TEST_PHONE).expect(200);
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			await request(t.http)
				.post('/v1/auth/otp/verify')
				.send({ requestId: body.requestId, code: '000000' })
				.expect(400);
		}
		await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: body.requestId, code: '123456' })
			.expect(200);
	});

	it('expired codes are rejected, and a code works only once', async () => {
		const { body } = await requestCode(TEST_PHONE).expect(200);
		await t.redis.client.del(`otp:req:${body.requestId}`); // simulate the 5 minutes passing
		const expired = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: body.requestId, code: '123456' })
			.expect(400);
		expect(expired.body.error.code).toBe('OTP_EXPIRED');

		await t.redis.client.del('otp:resend:+923000000001');
		const again = await requestCode(TEST_PHONE).expect(200);
		await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: again.body.requestId, code: '123456' })
			.expect(200);
		const reused = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: again.body.requestId, code: '123456' })
			.expect(400);
		expect(reused.body.error.code).toBe('OTP_EXPIRED');
	});

	it('rate limits: resend wait, then per-phone limit of 3 codes in 10 minutes', async () => {
		await requestCode(REAL_PHONE).expect(200);
		const tooSoon = await requestCode(REAL_PHONE).expect(429);
		expect(tooSoon.body.error.code).toBe('OTP_RESEND_TOO_SOON');
		expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);

		for (let i = 0; i < 2; i += 1) {
			await t.redis.client.del('otp:resend:+923012345678');
			await requestCode(REAL_PHONE).expect(200);
		}
		await t.redis.client.del('otp:resend:+923012345678');
		const limited = await requestCode(REAL_PHONE).expect(429);
		expect(limited.body.error.code).toBe('RATE_LIMITED');
		expect(sms.outbox).toHaveLength(3);
	});

	it('rate limits: one internet address cannot request codes for many numbers', async () => {
		for (let i = 0; i < 20; i += 1) {
			await requestCode(`0301${String(1000000 + i)}`, '10.9.9.9').expect(200);
		}
		const res = await requestCode('03019999999', '10.9.9.9').expect(429);
		expect(res.body.error.code).toBe('RATE_LIMITED');
		// A different address is unaffected.
		await requestCode('03019999999', '10.9.9.10').expect(200);
	});

	it('blocked numbers cannot get a code', async () => {
		await t.prisma.bannedIdentity.create({ data: { phoneE164: '+923012345678', reason: 'fraud' } });
		const res = await requestCode(REAL_PHONE).expect(403);
		expect(res.body.error.code).toBe('ACCOUNT_BLOCKED');
		expect(sms.outbox).toHaveLength(0);
	});

	it('/me needs a valid token and returns my account; I can set my name and language', async () => {
		await request(t.http).get('/v1/me').expect(401);
		await request(t.http).get('/v1/me').set('Authorization', 'Bearer not-a-token').expect(401);
		const { tokens } = await login();
		const auth = { Authorization: `Bearer ${tokens.accessToken}` };
		await request(t.http).get('/v1/me').set(auth).expect(200);
		const updated = await request(t.http)
			.patch('/v1/me')
			.set(auth)
			.send({ fullName: '  Ahmed Ali ', preferredLang: 'en' })
			.expect(200);
		expect(updated.body).toMatchObject({
			fullName: 'Ahmed Ali',
			preferredLang: 'en',
			needsProfile: false,
		});
		await request(t.http).patch('/v1/me').set(auth).send({ fullName: 'A' }).expect(400);
		await request(t.http).patch('/v1/me').set(auth).send({ role: 'ADMIN' }).expect(400); // unknown fields rejected
	});

	it('refresh rotates the token; the old one stops working', async () => {
		const { tokens } = await login();
		const next = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: tokens.refreshToken })
			.expect(200);
		expect(next.body.refreshToken).not.toBe(tokens.refreshToken);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${next.body.accessToken}`)
			.expect(200);
	});

	it('reusing an old refresh token logs out the whole login family (theft detection)', async () => {
		const { tokens } = await login();
		const next = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: tokens.refreshToken })
			.expect(200);

		const reuse = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: tokens.refreshToken })
			.expect(401);
		expect(reuse.body.error.code).toBe('REFRESH_REUSED');
		// The legitimate newer token is revoked too, and so is its access token — immediately.
		const blocked = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: next.body.refreshToken })
			.expect(401);
		expect(blocked.body.error.code).toBe('REFRESH_INVALID');
		const me = await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${next.body.accessToken}`)
			.expect(401);
		expect(me.body.error.code).toBe('SESSION_REVOKED');
	});

	it('logout ends the session immediately; other phones stay logged in until logout-all', async () => {
		const phoneA = await login();
		const phoneB = await login();
		await request(t.http)
			.post('/v1/auth/logout')
			.set('Authorization', `Bearer ${phoneA.tokens.accessToken}`)
			.expect(204);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${phoneA.tokens.accessToken}`)
			.expect(401);
		await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: phoneA.tokens.refreshToken })
			.expect(401);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${phoneB.tokens.accessToken}`)
			.expect(200);

		await request(t.http)
			.post('/v1/auth/logout-all')
			.set('Authorization', `Bearer ${phoneB.tokens.accessToken}`)
			.expect(204);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${phoneB.tokens.accessToken}`)
			.expect(401);
	});

	it('suspended accounts cannot log in or refresh', async () => {
		const { tokens, user } = await login();
		await t.prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
		await t.redis.client.del('otp:resend:+923000000001');
		const refresh = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: tokens.refreshToken })
			.expect(403);
		expect(refresh.body.error.code).toBe('ACCOUNT_BLOCKED');
		const req = await requestCode(TEST_PHONE).expect(200);
		const verify = await request(t.http)
			.post('/v1/auth/otp/verify')
			.send({ requestId: req.body.requestId, code: '123456' })
			.expect(403);
		expect(verify.body.error.code).toBe('ACCOUNT_BLOCKED');
	});

	it('an admin token can never be used as an app token', async () => {
		const adminToken = await t.app.get(TokenService).signAdmin({
			sub: '00000000-0000-7000-8000-000000000009',
			sid: 's',
			role: 'SUPER_ADMIN',
			dist: [],
		});
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${adminToken.token}`)
			.expect(401);
	});

	it('the access token contains no personal data', async () => {
		const { tokens } = await login();
		const payload = JSON.parse(
			Buffer.from(tokens.accessToken.split('.')[1] ?? '', 'base64url').toString(),
		);
		expect(JSON.stringify(payload)).not.toContain('923000000001');
		expect(Object.keys(payload).sort()).toEqual([
			'aud',
			'cap',
			'did',
			'exp',
			'iat',
			'iss',
			'roles',
			'sid',
			'sub',
		]);
	});

	it('too-old app versions must update (426)', async () => {
		await t.prisma.appSetting.create({
			data: { key: 'app.minVersion', value: { android: '0.2.0' } },
		});
		t.app.get(SettingsService).clearCache();
		const old = await request(t.http)
			.post('/v1/auth/otp/request')
			.set('X-App-Version', '0.1.9')
			.send({ phone: TEST_PHONE })
			.expect(426);
		expect(old.body.error).toMatchObject({
			code: 'UPGRADE_REQUIRED',
			details: { minVersion: '0.2.0' },
		});
		await request(t.http)
			.post('/v1/auth/otp/request')
			.set('X-App-Version', '0.2.0')
			.send({ phone: TEST_PHONE })
			.expect(200);
	});
});
