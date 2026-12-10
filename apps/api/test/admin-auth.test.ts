import argon2 from 'argon2';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REFRESH_GRACE_SECONDS, refreshGraceKey } from '../src/admin/admin-auth.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';

const PASSWORD = 'correct-horse-battery-staple';
/** Authenticator secret per test admin (shown once, on first login). */
const secrets = new Map<string, string>();

describe('staff login (password + authenticator code) and audit log', () => {
	let t: TestApp;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		secrets.clear();
		await resetDatabase(t.prisma, t.redis);
	});

	const createAdmin = async (
		email: string,
		role: 'SUPER_ADMIN' | 'OPS' | 'SUPPORT' = 'SUPER_ADMIN',
	) =>
		t.prisma.adminUser.create({
			data: {
				email,
				fullName: 'Test Admin',
				adminRole: role,
				passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }),
			},
		});

	const passwordStep = (email: string, password = PASSWORD) =>
		request(t.http).post('/v1/admin/auth/login').send({ email, password });

	/**
	 * Full login: password → (QR secret on first login) → code. Clears the per-30-second
	 * "code already used" markers so one test can log in several times in the same window.
	 */
	async function fullLogin(email: string) {
		const used = await t.redis.client.keys('admin:totp:used:*');
		if (used.length) await t.redis.client.del(...used);
		const step1 = await passwordStep(email).expect(200);
		if (step1.body.step === 'TOTP_SETUP') secrets.set(email, step1.body.manualKey);
		const secret = secrets.get(email) as string;
		const code = await generate({ secret });
		const step2 = await request(t.http)
			.post('/v1/admin/auth/totp')
			.send({ challengeToken: step1.body.challengeToken, code })
			.expect(200);
		return {
			session: step2.body,
			secret,
			auth: { Authorization: `Bearer ${step2.body.accessToken}` },
		};
	}

	it('first login sets up the authenticator with a QR link; later logins ask for the code', async () => {
		await createAdmin('boss@qareebgo.test');
		const first = await passwordStep('boss@qareebgo.test').expect(200);
		expect(first.body.step).toBe('TOTP_SETUP');
		expect(first.body.otpauthUrl).toMatch(
			/^otpauth:\/\/totp\/QareebGo:boss%40qareebgo\.test\?secret=/,
		);

		const code = await generate({ secret: first.body.manualKey });
		const session = await request(t.http)
			.post('/v1/admin/auth/totp')
			.send({ challengeToken: first.body.challengeToken, code })
			.expect(200);
		expect(session.body.admin).toMatchObject({ email: 'boss@qareebgo.test', role: 'SUPER_ADMIN' });
		expect(session.body.admin.permissions).toContain('audit.view');

		// The secret is stored encrypted, never in plain text.
		const row = await t.prisma.adminUser.findUniqueOrThrow({
			where: { email: 'boss@qareebgo.test' },
		});
		expect(Buffer.from(row.totpSecretEnc ?? []).toString()).not.toContain(first.body.manualKey);
		expect(row.totpEnabledAt).not.toBeNull();

		const second = await passwordStep('boss@qareebgo.test').expect(200);
		expect(second.body).toEqual({ step: 'TOTP_REQUIRED', challengeToken: expect.any(String) });
	});

	it('wrong password and unknown email give the same answer; 5 wrong passwords lock the account', async () => {
		await createAdmin('ops@qareebgo.test', 'OPS');
		const unknown = await passwordStep('nobody@qareebgo.test').expect(401);
		const wrong = await passwordStep('ops@qareebgo.test', 'nope').expect(401);
		expect(unknown.body.error.code).toBe(wrong.body.error.code);

		for (let i = 0; i < 4; i += 1) await passwordStep('ops@qareebgo.test', 'nope').expect(401);
		const locked = await passwordStep('ops@qareebgo.test').expect(429); // even the right password
		expect(locked.body.error.code).toBe('ADMIN_LOCKED');
	});

	it('parallel wrong passwords still lock the account (the failure count is atomic)', async () => {
		await createAdmin('race@qareebgo.test');
		// SEC-F01: a read-then-write counter let a burst of parallel guesses count as one failure.
		await Promise.all(
			Array.from({ length: 8 }, () => passwordStep('race@qareebgo.test', 'wrong-password-123')),
		);
		const after = await passwordStep('race@qareebgo.test').expect(429);
		expect(after.body.error.code).toBe('ADMIN_LOCKED');
	});

	it('a wrong code is refused and a used code cannot be used again', async () => {
		await createAdmin('boss@qareebgo.test');
		const { secret } = await fullLogin('boss@qareebgo.test');
		const step1 = await passwordStep('boss@qareebgo.test').expect(200);
		const bad = await request(t.http)
			.post('/v1/admin/auth/totp')
			.send({ challengeToken: step1.body.challengeToken, code: '000000' })
			.expect(401);
		expect(bad.body.error.code).toBe('TOTP_INVALID');
		// The code from the full login above was already used in this 30-second window.
		const reused = await request(t.http)
			.post('/v1/admin/auth/totp')
			.send({ challengeToken: step1.body.challengeToken, code: await generate({ secret }) })
			.expect(401);
		expect(reused.body.error.code).toBe('TOTP_REUSED');
	});

	it('a staff token works on admin routes only; an app user token is refused there', async () => {
		await createAdmin('boss@qareebgo.test');
		const { auth } = await fullLogin('boss@qareebgo.test');
		await request(t.http).get('/v1/admin/me').set(auth).expect(200);
		await request(t.http).get('/v1/me').set(auth).expect(401);

		const buyer = await loginAs(t, '03000000001');
		await request(t.http).get('/v1/admin/me').set(buyer.auth).expect(401);
	});

	it('permissions follow the role table: SUPPORT cannot read the audit log, OPS can', async () => {
		await createAdmin('support@qareebgo.test', 'SUPPORT');
		await createAdmin('ops@qareebgo.test', 'OPS');
		const support = await fullLogin('support@qareebgo.test');
		const ops = await fullLogin('ops@qareebgo.test');
		await request(t.http).get('/v1/admin/audit-logs').set(support.auth).expect(403);
		await request(t.http).get('/v1/admin/audit-logs').set(ops.auth).expect(200);
	});

	it('refresh rotates; reusing an old refresh token ends the session; logout ends it immediately', async () => {
		await createAdmin('boss@qareebgo.test');
		const { session } = await fullLogin('boss@qareebgo.test');
		const next = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(200);
		// Let the short grace window pass (see the parallel-refresh test below).
		await t.prisma.adminSession.updateMany({
			where: { rotatedAt: { not: null } },
			data: { rotatedAt: new Date(Date.now() - (REFRESH_GRACE_SECONDS + 1) * 1000) },
		});
		const reuse = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(401);
		expect(reuse.body.error.code).toBe('REFRESH_REUSED');
		await request(t.http)
			.get('/v1/admin/me')
			.set('Authorization', `Bearer ${next.body.accessToken}`)
			.expect(401);

		const again = await fullLogin('boss@qareebgo.test');
		await request(t.http).post('/v1/admin/auth/logout').set(again.auth).expect(204);
		await request(t.http).get('/v1/admin/me').set(again.auth).expect(401);
		await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: again.session.refreshToken })
			.expect(401);
	});

	it('parallel refreshes with the same token (several pages loading) keep the staff member logged in', async () => {
		await createAdmin('boss@qareebgo.test');
		const { session } = await fullLogin('boss@qareebgo.test');
		const results = await Promise.all(
			Array.from({ length: 4 }, () =>
				request(t.http).post('/v1/admin/auth/refresh').send({ refreshToken: session.refreshToken }),
			),
		);
		expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
		// Everyone gets the SAME new session, so whichever cookie the browser keeps is valid.
		const pairs = new Set(results.map((r) => `${r.body.refreshToken}|${r.body.accessToken}`));
		expect(pairs.size).toBe(1);
		const fresh = results[0]?.body as { accessToken: string; refreshToken: string };
		await request(t.http)
			.get('/v1/admin/me')
			.set('Authorization', `Bearer ${fresh.accessToken}`)
			.expect(200);
		expect(await t.prisma.adminSession.count({ where: { revokedAt: null } })).toBe(1);
		// The cached copy is encrypted: the new refresh token is not readable in Redis.
		const cached = await t.redis.client.get(refreshGraceKey(session.refreshToken));
		expect(cached).toBeTruthy();
		expect(cached).not.toContain(fresh.refreshToken);
		// The new token keeps rotating normally.
		await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: fresh.refreshToken })
			.expect(200);
	});

	it('an old refresh token used after the grace window ends the whole session family', async () => {
		await createAdmin('boss@qareebgo.test');
		const { session } = await fullLogin('boss@qareebgo.test');
		const next = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(200);
		await t.prisma.adminSession.updateMany({
			where: { rotatedAt: { not: null } },
			data: { rotatedAt: new Date(Date.now() - (REFRESH_GRACE_SECONDS + 1) * 1000) },
		});
		const reuse = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(401);
		expect(reuse.body.error.code).toBe('REFRESH_REUSED');
		expect(await t.prisma.adminSession.count({ where: { revokedAt: null } })).toBe(0);
		await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: next.body.refreshToken })
			.expect(401);
	});

	it('inside the grace window, an old token cannot bring back a session that was logged out', async () => {
		await createAdmin('boss@qareebgo.test');
		const { session } = await fullLogin('boss@qareebgo.test');
		const next = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(200);
		await request(t.http)
			.post('/v1/admin/auth/logout')
			.set('Authorization', `Bearer ${next.body.accessToken}`)
			.expect(204);
		const res = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(401);
		expect(res.body.error.code).toBe('REFRESH_REUSED');
	});

	it('sessions expire after 30 idle minutes', async () => {
		await createAdmin('boss@qareebgo.test');
		const { session } = await fullLogin('boss@qareebgo.test');
		await t.prisma.adminSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
		const res = await request(t.http)
			.post('/v1/admin/auth/refresh')
			.send({ refreshToken: session.refreshToken })
			.expect(401);
		expect(res.body.error.code).toBe('SESSION_EXPIRED');
	});

	it('the audit log records logins and failures, never secrets, and cannot be edited', async () => {
		await createAdmin('boss@qareebgo.test');
		await passwordStep('boss@qareebgo.test', 'wrong-password').expect(401);
		const { auth } = await fullLogin('boss@qareebgo.test');
		const res = await request(t.http).get('/v1/admin/audit-logs').set(auth).expect(200);
		const actions = res.body.items.map((i: { action: string }) => i.action);
		expect(actions).toEqual(expect.arrayContaining(['admin.login_failed', 'admin.totp_enabled']));
		expect(res.body.items[0].actorLabel).toBe('boss@qareebgo.test');
		expect(JSON.stringify(res.body)).not.toContain('wrong-password');
		await expect(t.prisma.$executeRaw`UPDATE audit_logs SET action = 'tampered'`).rejects.toThrow(
			/APPEND_ONLY/,
		);
		await expect(t.prisma.$executeRaw`DELETE FROM audit_logs`).rejects.toThrow(/APPEND_ONLY/);
	});

	it('the audit log is paginated newest first', async () => {
		await createAdmin('boss@qareebgo.test');
		for (let i = 0; i < 3; i += 1) await passwordStep('boss@qareebgo.test', `bad-${i}`).expect(401);
		const { auth } = await fullLogin('boss@qareebgo.test');
		const page1 = await request(t.http).get('/v1/admin/audit-logs?limit=2').set(auth).expect(200);
		expect(page1.body.items).toHaveLength(2);
		expect(page1.body.nextCursor).toBeTruthy();
		const page2 = await request(t.http)
			.get(`/v1/admin/audit-logs?limit=2&cursor=${page1.body.nextCursor}`)
			.set(auth)
			.expect(200);
		const ids = [...page1.body.items, ...page2.body.items].map((i: { id: string }) => i.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Date(page1.body.items[0].createdAt) >= new Date(page2.body.items[0].createdAt)).toBe(
			true,
		);
	});
});
