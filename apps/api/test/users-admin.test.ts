/**
 * Staff account help (D-089, owner checks 3 and 10): reset codes only after a recorded identity
 * check, with the right permission, single use, 30 minutes, audit-logged without the code, and the
 * account's phones told at once. Ban / suspend log out every phone. Staff never verify a number.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { ConsolePushProvider } from '../src/notifications/push.provider.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs, nextTestIp, TEST_PASSWORD } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

const BUYER = '03004440001';

describe('staff account help (D-089)', () => {
	let t: TestApp;
	let push: ConsolePushProvider;

	beforeAll(async () => {
		t = await createTestApp();
		push = t.app.get(ConsolePushProvider);
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		push.sent.length = 0;
	});

	async function drainOutbox() {
		const bus = t.app.get(EventBus);
		const rows = await t.prisma.outboxEvent.findMany({ orderBy: { id: 'asc' } });
		for (const r of rows)
			await bus.dispatch({
				eventId: r.id,
				aggregateType: r.aggregateType,
				aggregateId: r.aggregateId,
				eventType: r.eventType,
				payload: r.payload as Record<string, unknown>,
				occurredAt: r.createdAt.toISOString(),
			});
	}

	const reset = (phone: string, code: string, newPassword = 'new-pass-2027') =>
		request(t.http)
			.post('/v1/auth/password/reset')
			.set('X-Forwarded-For', nextTestIp())
			.send({ phone, code, newPassword });
	const login = (phone: string, password: string) =>
		request(t.http)
			.post('/v1/auth/login')
			.set('X-Forwarded-For', nextTestIp())
			.send({ phone, password });

	it('only staff with the reset permission may look up accounts or issue codes', async () => {
		const buyer = await loginAs(t, BUYER);
		for (const role of ['SUPPORT', 'FINANCE', 'CATALOG'] as const) {
			const staff = await loginAdmin(t, `${role.toLowerCase()}@qareebgo.test`, role);
			await request(t.http)
				.get(`/v1/admin/users/lookup?phone=${BUYER}`)
				.set(staff.auth)
				.expect(403);
			await request(t.http)
				.post(`/v1/admin/users/${buyer.userId}/reset-code`)
				.set(staff.auth)
				.send({ identityCheck: 'ORDER_DETAILS', note: 'asked about past orders' })
				.expect(403);
		}
		// An app token is never a staff token.
		await request(t.http).get(`/v1/admin/users/lookup?phone=${BUYER}`).set(buyer.auth).expect(401);
		const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
		const found = await request(t.http)
			.get('/v1/admin/users/lookup')
			.query({ phone: '+92 300 4440001' })
			.set(ops.auth)
			.expect(200);
		expect(found.body).toMatchObject({
			id: buyer.userId,
			phone: '*********0001',
			accountType: 'BUYER',
			hasPassword: true,
			phoneVerified: false,
			kycOnFile: false,
			ordersCount: 0,
			resetCodeActiveUntil: null,
		});
		await request(t.http).get('/v1/admin/users/lookup?phone=03019998888').set(ops.auth).expect(404);
	});

	it('a code needs an identity check that fits the account', async () => {
		const buyer = await loginAs(t, BUYER);
		const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
		const issue = (identityCheck: string, note = 'checked with the caller on a voice call') =>
			request(t.http)
				.post(`/v1/admin/users/${buyer.userId}/reset-code`)
				.set(ops.auth)
				.send({ identityCheck, note });
		const noKyc = await issue('KYC_SELFIE').expect(400);
		expect(noKyc.body.error.code).toBe('IDENTITY_CHECK_UNAVAILABLE');
		const noOrders = await issue('ORDER_DETAILS').expect(400);
		expect(noOrders.body.error.code).toBe('IDENTITY_CHECK_UNAVAILABLE');
		await issue('OTHER').expect(403); // super admin only
		await issue('ORDER_DETAILS', 'short').expect(400); // a real note is required
		expect(
			(await t.prisma.user.findUniqueOrThrow({ where: { id: buyer.userId } })).resetCodeHash,
		).toBeNull();
	});

	it('KYC check for a shop owner: code works once, warns the phones, is audit-logged without the code', async () => {
		const m = await setupMarket(t);
		await request(t.http)
			.put('/v1/me/device')
			.set(m.owner.auth)
			.send({ fcmToken: 'owner-old-phone-token-1' })
			.expect(204);
		const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
		const res = await request(t.http)
			.post(`/v1/admin/users/${m.owner.userId}/reset-code`)
			.set(ops.auth)
			.send({ identityCheck: 'KYC_SELFIE', note: 'live selfie matched approved shop KYC photo' })
			.expect(200);
		expect(res.body.code).toMatch(/^[A-Z2-7]{10}$/);
		const minutes = (new Date(res.body.expiresAt).getTime() - Date.now()) / 60_000;
		expect(minutes).toBeGreaterThan(29);
		expect(minutes).toBeLessThanOrEqual(30);

		// The real owner's phone hears about it at once.
		await drainOutbox();
		expect(push.sent.map((p) => [p.tokens[0], p.message.data.type])).toContainEqual([
			'owner-old-phone-token-1',
			'securityResetCodeIssued',
		]);
		// Audit: who, which check and why — never the code.
		const audit = await t.prisma.auditLog.findFirstOrThrow({
			where: { action: 'user.reset_code_issued', entityId: m.owner.userId },
		});
		expect(audit.actorId).toBe(ops.adminId);
		expect(audit.after).toMatchObject({ identityCheck: 'KYC_SELFIE' });
		expect(JSON.stringify(audit)).not.toContain(res.body.code);

		const used = await reset('03001110001', res.body.code).expect(200);
		await request(t.http).get('/v1/me').set(m.owner.auth).expect(401); // old sessions ended
		await reset('03001110001', res.body.code, 'other-pass-2028').expect(400); // single use
		await login('03001110001', 'new-pass-2027').expect(200);
		expect(used.body.user.phoneVerified).toBe(false); // staff help never verifies a number
		push.sent.length = 0;
		await drainOutbox();
		expect(push.sent.map((p) => p.message.data.type)).toContain('securityPasswordChanged');
	});

	it('a new code replaces the old one; at most 3 codes a day per account', async () => {
		const buyer = await loginAs(t, BUYER);
		const boss = await loginAdmin(t, 'boss@qareebgo.test', 'SUPER_ADMIN');
		const issue = () =>
			request(t.http)
				.post(`/v1/admin/users/${buyer.userId}/reset-code`)
				.set(boss.auth)
				.send({ identityCheck: 'OTHER', note: 'met in person at the office with original CNIC' });
		const first = (await issue().expect(200)).body.code as string;
		const second = (await issue().expect(200)).body.code as string;
		await reset(BUYER, first).expect(400);
		await issue().expect(200);
		await issue().expect(429);
		await reset(BUYER, second).expect(400); // replaced by the third
	});

	it('ban: logs out every phone, blocks login and the number; suspended accounts get no code', async () => {
		const buyer = await loginAs(t, BUYER);
		const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
		const banned = await request(t.http)
			.post(`/v1/admin/users/${buyer.userId}/status`)
			.set(ops.auth)
			.send({ status: 'BANNED', reason: 'fake orders to many shops' })
			.expect(200);
		expect(banned.body).toMatchObject({ status: 'BANNED', banned: true });
		await request(t.http).get('/v1/me').set(buyer.auth).expect(401);
		const blocked = await login(BUYER, TEST_PASSWORD).expect(403);
		expect(blocked.body.error.code).toBe('ACCOUNT_BLOCKED');
		expect(await t.prisma.bannedIdentity.count({ where: { phoneE164: '+923004440001' } })).toBe(1);
		const code = await request(t.http)
			.post(`/v1/admin/users/${buyer.userId}/reset-code`)
			.set(ops.auth)
			.send({ identityCheck: 'ORDER_DETAILS', note: 'asked about past orders' })
			.expect(409);
		expect(code.body.error.code).toBe('ACCOUNT_NOT_ACTIVE');
		const audit = await t.prisma.auditLog.count({ where: { action: 'user.status' } });
		expect(audit).toBe(1);
		// Restore: login works again.
		await request(t.http)
			.post(`/v1/admin/users/${buyer.userId}/status`)
			.set(ops.auth)
			.send({ status: 'ACTIVE', reason: 'appeal accepted' })
			.expect(200);
		await login(BUYER, TEST_PASSWORD).expect(200);
	});

	it('district-limited staff cannot ban or issue reset codes (D-108)', async () => {
		const buyer = await loginAs(t, BUYER);
		const ops = await loginAdmin(t, 'ops-district@qareebgo.test', 'OPS', [
			'01900000-0000-7000-8000-000000000001',
		]);
		const ban = await request(t.http)
			.post(`/v1/admin/users/${buyer.userId}/status`)
			.set(ops.auth)
			.send({ status: 'BANNED', reason: 'fake orders to many shops' })
			.expect(403);
		expect(ban.body.error.code).toBe('ALL_DISTRICTS_ONLY');
		const code = await request(t.http)
			.post(`/v1/admin/users/${buyer.userId}/reset-code`)
			.set(ops.auth)
			.send({ identityCheck: 'ORDER_DETAILS', note: 'asked about past orders' })
			.expect(403);
		expect(code.body.error.code).toBe('ALL_DISTRICTS_ONLY');
		expect(await t.prisma.user.findUniqueOrThrow({ where: { id: buyer.userId } })).toMatchObject({
			status: 'ACTIVE',
		});
	});
});
