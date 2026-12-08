import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOGIN_DAILY_MAX_FAILS } from '../src/auth/auth.service.js';
import { PasswordService } from '../src/auth/password.service.js';
import { SessionService } from '../src/auth/session.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { TokenService } from '../src/auth/token.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { nextTestIp } from './helpers/cross-tenant.js';

const PHONE = '0300 0000001';
const E164 = '+923000000001';
const PASSWORD = 'green-tea-2026';
const device = { platform: 'android', appVersion: '0.1.0' };

type Auth = {
	tokens: { accessToken: string; refreshToken: string };
	user: { id: string };
	isNewUser: boolean;
	recoveryCode?: string;
};

describe('phone + password sign-in (D-089) and tokens', () => {
	let t: TestApp;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(SettingsService).clearCache();
	});

	const register = (body: object, ip = nextTestIp()) =>
		request(t.http).post('/v1/auth/register').set('X-Forwarded-For', ip).send(body);
	const loginReq = (body: object, ip = nextTestIp()) =>
		request(t.http).post('/v1/auth/login').set('X-Forwarded-For', ip).send(body);
	const resetReq = (body: object, ip = nextTestIp()) =>
		request(t.http).post('/v1/auth/password/reset').set('X-Forwarded-For', ip).send(body);

	const signUp = async (phone = PHONE, accountType = 'BUYER') =>
		(await register({ phone, password: PASSWORD, accountType, device }).expect(201)).body as Auth;
	/** Signs up the first time, logs in afterwards (same as the app). */
	const login = async (phone = PHONE): Promise<Auth> => {
		const exists = await t.prisma.user.count({ where: { phoneE164: E164 } });
		if (!exists && phone === PHONE) return signUp(phone);
		return (await loginReq({ phone, password: PASSWORD, device }).expect(200)).body as Auth;
	};

	it('sign-up creates the account with a password and shows a recovery code once', async () => {
		const first = await signUp();
		expect(first.isNewUser).toBe(true);
		expect(first.recoveryCode).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
		expect(first.user).toMatchObject({
			phone: E164,
			roles: ['BUYER'],
			capabilities: ['buyer'],
			needsProfile: true,
			phoneVerified: false, // no SMS: the number is NOT claimed as ownership-verified
			hasPassword: true,
		});
		const row = await t.prisma.user.findUniqueOrThrow({ where: { phoneE164: E164 } });
		expect(row.passwordHash).toMatch(/^\$argon2id\$/); // never plain text
		expect(row.passwordHash).not.toContain(PASSWORD);
		expect(row.phoneVerifiedAt).toBeNull();
		expect(row.phoneVerificationMethod).toBeNull();
		expect(Buffer.from(row.recoveryCodeHash ?? []).toString('utf8')).not.toContain(
			first.recoveryCode!.replace(/-/g, ''),
		);

		const second = await loginReq({ phone: '+92 300-0000001', password: PASSWORD }).expect(200);
		expect(second.body.isNewUser).toBe(false);
		expect(second.body.recoveryCode).toBeUndefined();
		expect(second.body.user.id).toBe(first.user.id);
	});

	it('the number is normalised silently: every Pakistani way of writing it is one account', async () => {
		await signUp('03000000001');
		for (const phone of [
			'+923000000001',
			'00923000000001',
			'923000000001',
			'0300-000 0001',
			'۰۳۰۰۰۰۰۰۰۰۱',
		]) {
			const dup = await register({ phone, password: PASSWORD, accountType: 'BUYER' }).expect(409);
			expect(dup.body.error.code).toBe('PHONE_TAKEN');
		}
		expect(await t.prisma.user.count()).toBe(1);
	});

	it('one number = one account type, also when two sign-ups race (D-082)', async () => {
		const [a, b] = await Promise.all([
			register({ phone: PHONE, password: PASSWORD, accountType: 'BUYER' }),
			register({ phone: PHONE, password: PASSWORD, accountType: 'RIDER' }),
		]);
		expect([a.status, b.status].sort()).toEqual([201, 409]);
		expect(await t.prisma.user.count()).toBe(1);
	});

	it('rejects invalid numbers and weak passwords with clear validation errors', async () => {
		for (const phone of ['12345', '0400 1234567', '+44 7700 900123', '']) {
			const res = await register({ phone, password: PASSWORD, accountType: 'BUYER' }).expect(400);
			expect(res.body.error.code).toBe('VALIDATION_FAILED');
		}
		for (const password of ['short', '12345678', 'Password', 'aaaaaaaaaa', 'x'.repeat(129)]) {
			await register({ phone: PHONE, password, accountType: 'BUYER' }).expect(400);
		}
		const same = await register({
			phone: PHONE,
			password: '3000000001',
			accountType: 'BUYER',
		}).expect(400);
		expect(same.body.error.code).toBe('PASSWORD_WEAK');
		await register({ phone: PHONE, password: PASSWORD, accountType: 'ADMIN' }).expect(400);
		await register({
			phone: PHONE,
			password: PASSWORD,
			accountType: 'BUYER',
			role: 'ADMIN',
		}).expect(400);
		expect(await t.prisma.user.count()).toBe(0);
	});

	it('wrong password and unknown number get the identical answer (no account discovery)', async () => {
		await signUp();
		const wrong = await loginReq({ phone: PHONE, password: 'not-my-password' }).expect(401);
		const unknown = await loginReq({ phone: '0301 2345678', password: 'not-my-password' }).expect(
			401,
		);
		expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
		expect(unknown.body.error).toMatchObject({
			code: wrong.body.error.code,
			message: wrong.body.error.message,
		});
	});

	it('locks a network after 5 wrong passwords for a number; even the right one waits there', async () => {
		await signUp();
		const ip = '10.5.5.5';
		for (let i = 0; i < 5; i++)
			await loginReq({ phone: PHONE, password: `wrong-${i}-pass` }, ip).expect(401);
		const locked = await loginReq({ phone: PHONE, password: PASSWORD }, ip).expect(429);
		expect(locked.body.error.code).toBe('LOGIN_LOCKED');
		expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
	});

	it('a stranger guessing from their network cannot lock the owner out (owner check 4)', async () => {
		await signUp();
		for (let i = 0; i < 6; i++)
			await loginReq({ phone: PHONE, password: `wrong-${i}-pass` }, '10.6.6.6');
		await loginReq({ phone: PHONE, password: 'wrong-x-pass' }, '10.6.6.6').expect(429);
		await loginReq({ phone: PHONE, password: PASSWORD }, '10.7.7.7').expect(200); // the owner's phone
	});

	it('two networks hammering a number all day cannot lock the owner out on a third (owner check 4)', async () => {
		await signUp();
		for (const ip of ['10.9.1.1', '10.9.1.2'])
			for (let i = 0; i < 30; i++) await loginReq({ phone: PHONE, password: `ham-${i}-xx` }, ip);
		// Locked networks added nothing more to the daily count.
		expect(Number(await t.redis.client.get('login:fail:day:+923000000001'))).toBe(10);
		await loginReq({ phone: PHONE, password: PASSWORD }, '10.9.1.3').expect(200);
	});

	it('one network counts at most 10 wrong tries a day towards the number', async () => {
		await signUp();
		const ip = '10.9.2.1';
		for (let round = 0; round < 2; round++) {
			for (let i = 0; i < 5; i++)
				await loginReq({ phone: PHONE, password: `r${round}-${i}-xx` }, ip).expect(401);
			await t.redis.client.del(`login:fail:+923000000001:${ip}`); // 15 minutes pass
		}
		const capped = await loginReq({ phone: PHONE, password: 'r2-0-xx' }, ip).expect(429);
		expect(capped.body.error.code).toBe('LOGIN_LOCKED');
		expect(Number(await t.redis.client.get('login:fail:day:+923000000001'))).toBe(10);
	});

	it('IPv6 addresses in one /64 are one network (rotating addresses gives no extra tries)', async () => {
		await signUp();
		for (let i = 0; i < 5; i++)
			await loginReq({ phone: PHONE, password: `v6-${i}-xx` }, `2001:db8:7:8::${i + 1}`).expect(
				401,
			);
		await loginReq({ phone: PHONE, password: PASSWORD }, '2001:db8:7:8:ffff::9').expect(429);
		await loginReq({ phone: PHONE, password: PASSWORD }, '2001:db8:7:9::1').expect(200);
	});

	it('a right password resets the wrong-try count', async () => {
		await signUp();
		const ip = '10.5.5.6';
		for (let i = 0; i < 4; i++)
			await loginReq({ phone: PHONE, password: `wrong-${i}-pass` }, ip).expect(401);
		await loginReq({ phone: PHONE, password: PASSWORD }, ip).expect(200);
		for (let i = 0; i < 4; i++)
			await loginReq({ phone: PHONE, password: `wrong-${i}-pass` }, ip).expect(401);
		await loginReq({ phone: PHONE, password: PASSWORD }, ip).expect(200);
	});

	it('parallel guesses from one network cannot get more than 5 tries', async () => {
		await signUp();
		const results = await Promise.all(
			Array.from({ length: 12 }, (_, i) =>
				loginReq({ phone: PHONE, password: `guess-${i}-xx` }, '10.8.8.8'),
			),
		);
		expect(results.filter((r) => r.status === 401)).toHaveLength(5);
		expect(results.filter((r) => r.status === 429)).toHaveLength(7);
	});

	it('guessing spread over many networks stops at 50 a day; the recovery code unlocks the number', async () => {
		const first = await signUp();
		// In waves of 10 (the burst behaviour is covered by the one-network parallel test above).
		const statuses: number[] = [];
		for (let wave = 0; wave < LOGIN_DAILY_MAX_FAILS / 10; wave++) {
			const results = await Promise.all(
				Array.from({ length: 10 }, (_, i) =>
					loginReq({ phone: PHONE, password: `spread-${wave}-${i}-xx` }),
				),
			);
			statuses.push(...results.map((r) => r.status));
		}
		expect(statuses.filter((s) => s !== 401)).toEqual([]);
		const locked = await loginReq({ phone: PHONE, password: PASSWORD }).expect(429);
		expect(locked.body.error.code).toBe('LOGIN_LOCKED');
		await resetReq({ phone: PHONE, code: first.recoveryCode, newPassword: 'new-pass-2027' }).expect(
			200,
		);
		await loginReq({ phone: PHONE, password: 'new-pass-2027' }).expect(200);
	});

	it('rate limits: one internet address cannot try many numbers or create many accounts', async () => {
		const ip = '10.9.9.9';
		for (let i = 0; i < 30; i++)
			await loginReq({ phone: `0301${String(1_000_000 + i)}`, password: 'whatever-1' }, ip).expect(
				401,
			);
		const blocked = await loginReq({ phone: '03019999999', password: 'whatever-1' }, ip).expect(
			429,
		);
		expect(blocked.body.error.code).toBe('RATE_LIMITED');
		for (let i = 0; i < 10; i++)
			await register(
				{ phone: `0302${String(1_000_000 + i)}`, password: PASSWORD, accountType: 'BUYER' },
				ip,
			).expect(201);
		await register({ phone: '03029999999', password: PASSWORD, accountType: 'BUYER' }, ip).expect(
			429,
		);
	});

	it('blocked numbers cannot sign up', async () => {
		await t.prisma.bannedIdentity.create({ data: { phoneE164: '+923012345678', reason: 'fraud' } });
		const res = await register({
			phone: '0301 2345678',
			password: PASSWORD,
			accountType: 'BUYER',
		}).expect(403);
		expect(res.body.error.code).toBe('ACCOUNT_BLOCKED');
		expect(await t.prisma.user.count()).toBe(0);
	});

	it('suspended or banned accounts cannot log in or refresh (only after the password matched)', async () => {
		for (const status of ['SUSPENDED', 'BANNED'] as const) {
			await resetDatabase(t.prisma, t.redis);
			const { tokens, user } = await signUp();
			await t.prisma.user.update({ where: { id: user.id }, data: { status } });
			const refresh = await request(t.http)
				.post('/v1/auth/refresh')
				.send({ refreshToken: tokens.refreshToken })
				.expect(403);
			expect(refresh.body.error.code).toBe('ACCOUNT_BLOCKED');
			const ok = await loginReq({ phone: PHONE, password: PASSWORD }).expect(403);
			expect(ok.body.error.code).toBe('ACCOUNT_BLOCKED');
			const bad = await loginReq({ phone: PHONE, password: 'wrong-pass-1' }).expect(401);
			expect(bad.body.error.code).toBe('INVALID_CREDENTIALS'); // status not revealed to guessers
		}
	});

	it('SMS-era accounts move to a password only from a signed-in phone; the number alone claims nothing', async () => {
		const legacy = await t.prisma.user.create({
			data: {
				phoneE164: E164,
				phoneVerifiedAt: new Date(),
				phoneVerificationMethod: 'SMS_OTP',
				roles: { create: { role: 'BUYER' } },
			},
		});
		// A stranger who only knows the number: cannot sign up, log in or reset.
		const taken = await register({ phone: PHONE, password: PASSWORD, accountType: 'BUYER' }).expect(
			409,
		);
		expect(taken.body.error.code).toBe('PHONE_TAKEN');
		for (const password of [PASSWORD, 'x']) await loginReq({ phone: PHONE, password }).expect(401);
		await resetReq({
			phone: PHONE,
			code: 'AAAA-BBBB-CCCC-DDDD',
			newPassword: 'new-pass-2027',
		}).expect(400);
		// The owner's phone, still signed in from the SMS era (its refresh token), sets the first password.
		const session = await t.app
			.get(SessionService)
			.create(t.prisma, { userId: legacy.id, deviceId: null });
		const refreshed = await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(200);
		const auth = { Authorization: `Bearer ${refreshed.body.accessToken}` };
		const me = await request(t.http).get('/v1/me').set(auth).expect(200);
		expect(me.body).toMatchObject({ hasPassword: false, phoneVerified: true });
		const set = await request(t.http)
			.post('/v1/auth/password')
			.set(auth)
			.send({ newPassword: 'new-pass-2027' })
			.expect(200);
		expect(set.body.recoveryCode).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
		await loginReq({ phone: PHONE, password: 'new-pass-2027' }).expect(200);
		// From now on the current password is needed.
		await request(t.http)
			.post('/v1/auth/password')
			.set(auth)
			.send({ newPassword: 'other-pass-2028' })
			.expect(401);
		const row = await t.prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
		expect(row.phoneVerificationMethod).toBe('SMS_OTP'); // historic evidence kept, nothing new claimed
	});

	it('the database refuses a second account type on one account (D-082)', async () => {
		const { user } = await signUp();
		await expect(
			t.prisma.userRole.create({ data: { userId: user.id, role: 'RIDER' } }),
		).rejects.toThrow();
		expect(await t.prisma.userRole.count({ where: { userId: user.id } })).toBe(1);
	});

	it('the removed SMS login routes tell old app builds to update (426)', async () => {
		for (const path of ['/v1/auth/otp/request', '/v1/auth/otp/verify']) {
			const res = await request(t.http).post(path).send({ phone: PHONE }).expect(426);
			expect(res.body.error.code).toBe('UPGRADE_REQUIRED');
		}
	});

	it('changing the password needs the current one and signs out other phones', async () => {
		const phoneA = await signUp();
		const phoneB = (await loginReq({ phone: PHONE, password: PASSWORD }).expect(200)).body as Auth;
		const authA = { Authorization: `Bearer ${phoneA.tokens.accessToken}` };
		const wrong = await request(t.http)
			.post('/v1/auth/password')
			.set(authA)
			.send({ currentPassword: 'nope-nope-1', newPassword: 'new-pass-2027' })
			.expect(401);
		expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
		await request(t.http)
			.post('/v1/auth/password')
			.set(authA)
			.send({ newPassword: 'new-pass-2027' })
			.expect(401);
		await request(t.http)
			.post('/v1/auth/password')
			.set(authA)
			.send({ currentPassword: PASSWORD, newPassword: 'new-pass-2027' })
			.expect(200);
		await request(t.http).get('/v1/me').set(authA).expect(200); // this phone stays signed in
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${phoneB.tokens.accessToken}`)
			.expect(401);
		await loginReq({ phone: PHONE, password: PASSWORD }).expect(401);
		await loginReq({ phone: PHONE, password: 'new-pass-2027' }).expect(200);
	});

	it('a signed-in phone cannot guess the current password (5 tries / 15 min)', async () => {
		const first = await signUp();
		const auth = { Authorization: `Bearer ${first.tokens.accessToken}` };
		for (let i = 0; i < 5; i++)
			await request(t.http)
				.post('/v1/auth/password')
				.set(auth)
				.send({ currentPassword: `guess-${i}-xx`, newPassword: 'new-pass-2027' })
				.expect(401);
		await request(t.http)
			.post('/v1/auth/password')
			.set(auth)
			.send({ currentPassword: PASSWORD, newPassword: 'new-pass-2027' })
			.expect(429);
	});

	it('forgot password: the recovery code works once, signs out every phone and gives a new code', async () => {
		const first = await signUp();
		const wrong = await resetReq({
			phone: PHONE,
			code: 'AAAA-BBBB-CCCC-DDDD',
			newPassword: 'new-pass-2027',
		}).expect(400);
		expect(wrong.body.error.code).toBe('RESET_CODE_INVALID');
		const unknown = await resetReq({
			phone: '0301 2345678',
			code: first.recoveryCode,
			newPassword: 'new-pass-2027',
		}).expect(400);
		expect(unknown.body.error).toMatchObject({
			code: wrong.body.error.code,
			message: wrong.body.error.message,
		});

		const reset = await resetReq({
			phone: PHONE,
			code: first.recoveryCode!.toLowerCase(), // case and dashes do not matter
			newPassword: 'new-pass-2027',
		}).expect(200);
		expect(reset.body.recoveryCode).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
		expect(reset.body.recoveryCode).not.toBe(first.recoveryCode);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${first.tokens.accessToken}`)
			.expect(401);
		await request(t.http)
			.post('/v1/auth/refresh')
			.send({ refreshToken: first.tokens.refreshToken })
			.expect(401);
		await request(t.http)
			.get('/v1/me')
			.set('Authorization', `Bearer ${reset.body.tokens.accessToken}`)
			.expect(200);
		await loginReq({ phone: PHONE, password: 'new-pass-2027' }).expect(200);
		// the old code is used up
		await resetReq({
			phone: PHONE,
			code: first.recoveryCode,
			newPassword: 'other-pass-2028',
		}).expect(400);
	});

	it('two parallel resets with the same code: only one wins', async () => {
		const first = await signUp();
		const results = await Promise.all(
			['pass-one-2027', 'pass-two-2027'].map((newPassword) =>
				resetReq({ phone: PHONE, code: first.recoveryCode, newPassword }),
			),
		);
		expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
	});

	it('a staff reset code works once and only for 30 minutes', async () => {
		const { user } = await signUp();
		const pw = t.app.get(PasswordService);
		const issue = async (expiresAt: Date) => {
			const c = pw.newResetCode();
			await t.prisma.user.update({
				where: { id: user.id },
				data: { resetCodeHash: c.hash, resetCodeExpiresAt: expiresAt },
			});
			return c.code;
		};
		const expired = await issue(new Date(Date.now() - 1000));
		await resetReq({ phone: PHONE, code: expired, newPassword: 'new-pass-2027' }).expect(400);
		const fresh = await issue(new Date(Date.now() + 30 * 60_000));
		await resetReq({ phone: PHONE, code: fresh, newPassword: 'new-pass-2027' }).expect(200);
		await resetReq({ phone: PHONE, code: fresh, newPassword: 'other-pass-2028' }).expect(400);
		const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
		expect(row.resetCodeHash).toBeNull();
	});

	it("reset tries are limited per number and network; a stranger cannot use up the owner's tries", async () => {
		const first = await signUp();
		const bad = { phone: PHONE, code: 'AAAA-BBBB-CCCC-DDDD', newPassword: 'new-pass-2027' };
		for (let i = 0; i < 5; i++) await resetReq(bad, '10.4.4.4').expect(400);
		await resetReq(bad, '10.4.4.4').expect(429);
		await resetReq({ ...bad, code: first.recoveryCode }, '10.4.4.5').expect(200);
	});

	it('a new recovery code needs the password; the old code stops working', async () => {
		const first = await signUp();
		const auth = { Authorization: `Bearer ${first.tokens.accessToken}` };
		await request(t.http)
			.post('/v1/auth/recovery-code')
			.set(auth)
			.send({ password: 'wrong-pass-1' })
			.expect(401);
		const next = await request(t.http)
			.post('/v1/auth/recovery-code')
			.set(auth)
			.send({ password: PASSWORD })
			.expect(200);
		await resetReq({ phone: PHONE, code: first.recoveryCode, newPassword: 'new-pass-2027' }).expect(
			400,
		);
		await resetReq({
			phone: PHONE,
			code: next.body.recoveryCode,
			newPassword: 'new-pass-2027',
		}).expect(200);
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
		const old = await loginReq({ phone: PHONE, password: PASSWORD })
			.set('X-App-Version', '0.1.9')
			.expect(426);
		expect(old.body.error).toMatchObject({
			code: 'UPGRADE_REQUIRED',
			details: { minVersion: '0.2.0' },
		});
		await loginReq({ phone: PHONE, password: PASSWORD }).set('X-App-Version', '0.2.0').expect(401);
	});
});
