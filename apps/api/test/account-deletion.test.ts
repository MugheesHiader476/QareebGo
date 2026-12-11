/**
 * "Delete my account" (task 6.4; Play policy; docs/plan/04 §6): refused while something is still
 * running, otherwise personal data is anonymised at once and every login ends; order records stay.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { MoneyService } from '../src/money/money.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs, TEST_PASSWORD } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

describe('account deletion', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
	});

	const remove = (auth: Record<string, string>) =>
		request(t.http)
			.post('/v1/me/delete')
			.set(auth)
			.send({ confirm: 'DELETE', password: TEST_PASSWORD });

	async function deliveredOrder() {
		const oil = await m.product('cooking-oil');
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 1 }],
				addressId: m.addressId,
			})
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `del-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		return o.body.id as string;
	}

	it('must type DELETE; refused while an order is still running', async () => {
		await request(t.http)
			.post('/v1/me/delete')
			.set(m.buyer.auth)
			.send({ confirm: 'yes', password: TEST_PASSWORD })
			.expect(400);
		await deliveredOrder(); // PLACED = still running
		const r = await remove(m.buyer.auth).expect(409);
		expect(r.body.error.code).toBe('ACCOUNT_HAS_ACTIVE_ORDERS');
	});

	it('needs the password (R-01): a wrong or missing password deletes nothing; guesses are limited', async () => {
		for (const body of [
			{ confirm: 'DELETE' },
			{ confirm: 'DELETE', password: 'not-the-password' },
		]) {
			const r = await request(t.http)
				.post('/v1/me/delete')
				.set(m.buyer.auth)
				.send(body)
				.expect(401);
			expect(r.body.error.code).toBe('INVALID_CREDENTIALS');
		}
		const user = await t.prisma.user.findUniqueOrThrow({ where: { id: m.buyer.userId } });
		expect(user.status).not.toBe('DELETED');
		// 5 tries per 15 minutes: the 6th is refused even with the right password.
		for (let i = 0; i < 3; i++)
			await request(t.http)
				.post('/v1/me/delete')
				.set(m.buyer.auth)
				.send({ confirm: 'DELETE', password: 'wrong' })
				.expect(401);
		await remove(m.buyer.auth).expect(429);
	});

	it('anonymises the buyer, ends every login, keeps the order; the phone can sign up again', async () => {
		const orderId = await deliveredOrder();
		await t.prisma.order.update({ where: { id: orderId }, data: { status: 'COMPLETED' } });
		await remove(m.buyer.auth).expect(204);

		const user = await t.prisma.user.findUniqueOrThrow({ where: { id: m.buyer.userId } });
		expect(user).toMatchObject({ status: 'DELETED', fullName: null });
		// Sign-in secrets go too (D-089).
		expect(user).toMatchObject({
			passwordHash: null,
			recoveryCodeHash: null,
			resetCodeHash: null,
			phoneVerifiedAt: null,
			phoneVerificationMethod: null,
		});
		expect(user.phoneE164).not.toContain('300111');
		const address = await t.prisma.address.findFirstOrThrow({ where: { userId: m.buyer.userId } });
		expect(address).toMatchObject({ landmarkText: '—', contactPhone: null });
		expect(address.deletedAt).not.toBeNull();
		const order = await t.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
		expect(order.addressSnapshot).toEqual({ landmarkText: '—' });
		expect(await t.prisma.device.count({ where: { userId: m.buyer.userId } })).toBe(0);
		// The old login no longer works.
		await request(t.http).get('/v1/me').set(m.buyer.auth).expect(401);
		// The same number signs up as a brand-new account.
		const again = await loginAs(t, '03001110002');
		expect(again.userId).not.toBe(m.buyer.userId);
	});

	it('a shop owner who still owes QareebGo is asked to pay first; a paid-up shop is closed', async () => {
		const orderId = await deliveredOrder();
		await t.prisma.order.update({
			where: { id: orderId },
			data: { status: 'DELIVERED', deliveredAt: new Date() },
		});
		await t.app.get(MoneyService).postDelivered(orderId);
		const owes = await remove(m.owner.auth).expect(409);
		expect(owes.body.error.code).toBe('SHOP_OWES_QAREEBGO');

		const fresh = await loginAs(t, '03001110005', 'SHOP_OWNER');
		const shop = await t.prisma.shop.create({
			data: {
				ownerUserId: fresh.userId,
				districtId: m.district.id,
				name: 'Paid up',
				slug: 'paid-up',
				lat: 31.52,
				lng: 74.35,
				status: 'ACTIVE',
			},
		});
		await remove(fresh.auth).expect(204);
		expect(await t.prisma.shop.findUniqueOrThrow({ where: { id: shop.id } })).toMatchObject({
			status: 'CLOSED',
			isOpen: false,
		});
	});
});
