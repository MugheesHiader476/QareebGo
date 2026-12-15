/** "Shop again" on Home (doc 18 §2.7, D-102): the last delivered basket at today's prices. */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

describe('shop again', () => {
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

	async function deliveredOrder(items: { productId: string; quantity: number }[]) {
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({ shopId: m.shop.id, items, addressId: m.addressId })
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `key-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		const act = (path: string, body: object = {}) =>
			request(t.http)
				.post(`/v1/shop/orders/${o.body.id}/${path}`)
				.set(m.owner.auth)
				.send(body)
				.expect(200);
		await act('accept', { prepMinutes: 10 });
		await act('ready');
		await act('self-deliver');
		const mine = await request(t.http).get(`/v1/orders/${o.body.id}`).set(m.buyer.auth);
		await act('delivered', { code: mine.body.deliveryCode });
		return o.body as { id: string; orderNo: string };
	}

	const shopAgain = (auth = m.buyer.auth) =>
		request(t.http).get('/v1/orders/shop-again').set(auth).expect(200);

	it('nothing before the first delivery; then the basket at today’s prices without sold-out items', async () => {
		expect((await shopAgain()).body).toEqual({ last: null });

		const oil = await m.product('cooking-oil', { name: 'Oil' });
		const rice = await m.product('rice', { name: 'Rice' });
		const soap = await m.product('cooking-oil', {
			name: 'Soap',
			stockMode: 'TRACKED',
			stockQty: 10,
		});
		const o = await deliveredOrder([
			{ productId: oil.id, quantity: 2 },
			{ productId: rice.id, quantity: 1 },
			{ productId: soap.id, quantity: 4 },
		]);

		// After delivery: oil got dearer, rice ran out, only 3 soaps are left.
		await t.prisma.product.update({ where: { id: oil.id }, data: { pricePaisa: 60_000n } });
		await t.prisma.product.update({ where: { id: rice.id }, data: { inStock: false } });
		await t.prisma.product.update({ where: { id: soap.id }, data: { stockQty: 3 } });

		const res = await shopAgain();
		expect(res.body.last).toMatchObject({
			orderId: o.id,
			orderNo: o.orderNo,
			shop: { id: m.shop.id },
			missingCount: 1,
		});
		expect(
			res.body.last.items.map((i: { name: string; quantity: number; pricePaisa: number }) => [
				i.name,
				i.quantity,
				i.pricePaisa,
			]),
		).toEqual([
			['Oil', 2, 60_000],
			['Soap', 3, 50_000],
		]);
	});

	it('only the buyer’s own orders; nothing when the shop is no longer active', async () => {
		const oil = await m.product('cooking-oil');
		await deliveredOrder([{ productId: oil.id, quantity: 1 }]);

		const other = await loginAs(t, '03001110009');
		expect((await shopAgain(other.auth)).body).toEqual({ last: null });

		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { status: 'SUSPENDED', suspensionSource: 'STAFF' },
		});
		expect((await shopAgain()).body).toEqual({ last: null });
	});

	it('nothing while the shop is on holiday; back when the holiday ends', async () => {
		const oil = await m.product('cooking-oil');
		await deliveredOrder([{ productId: oil.id, quantity: 1 }]);
		const day = (offset: number) =>
			new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { holidayFrom: new Date(day(-1)), holidayTo: new Date(day(1)) },
		});
		expect((await shopAgain()).body).toEqual({ last: null });

		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { holidayFrom: new Date(day(3)), holidayTo: new Date(day(5)) },
		});
		expect((await shopAgain()).body.last).not.toBeNull();
	});

	it('needs a login', async () => {
		await request(t.http).get('/v1/orders/shop-again').expect(401);
	});
});
