/**
 * Holiday mode (doc 18 §2.1, D-098): closed on whole Pakistan days, hidden from browse, refused at
 * checkout, shown on the shop page, ends by itself.
 */
import { pakistanDate } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { BUYER_POINT, setupMarket } from './helpers/market.js';

const DAY = 86_400_000;
const pkDay = (offsetDays: number) => pakistanDate(new Date(Date.now() + offsetDays * DAY));

describe('shop holiday mode (D-098)', () => {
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

	const setHoliday = (holiday: object | null) =>
		request(t.http).patch('/v1/shop').set(m.owner.auth).send({ holiday });
	const nearby = async () =>
		(
			await request(t.http)
				.get('/v1/shops')
				.query({ ...BUYER_POINT })
				.expect(200)
		).body.items as { id: string }[];
	const detail = async () =>
		(
			await request(t.http)
				.get(`/v1/shops/${m.shop.id}`)
				.query({ ...BUYER_POINT })
				.expect(200)
		).body;

	it('a running holiday hides the shop, closes it and refuses checkout; ending it reopens', async () => {
		const oil = await m.product('cooking-oil');
		expect((await nearby()).map((s) => s.id)).toContain(m.shop.id);

		const from = pkDay(0);
		const to = pkDay(2);
		const res = await setHoliday({ from, to, note: 'Closed for Eid' }).expect(200);
		expect(res.body.shop).toMatchObject({
			isOpen: true,
			isOpenNow: false,
			holiday: { from, to, note: 'Closed for Eid' },
		});

		expect((await nearby()).map((s) => s.id)).not.toContain(m.shop.id);
		const page = await detail();
		expect(page).toMatchObject({ isOpenNow: false, holiday: { from, to, note: 'Closed for Eid' } });

		const quote = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 1 }],
				addressId: m.addressId,
			})
			.expect(200);
		expect(quote.body.canOrder).toBe(false);
		expect(quote.body.problems).toContain('SHOP_CLOSED');

		const ended = await setHoliday(null).expect(200);
		expect(ended.body.shop).toMatchObject({ isOpenNow: true, holiday: null });
		expect((await nearby()).map((s) => s.id)).toContain(m.shop.id);
	});

	it('a holiday still to come is announced but the shop stays open until it starts', async () => {
		const from = pkDay(3);
		const to = pkDay(5);
		await setHoliday({ from, to }).expect(200);
		expect((await nearby()).map((s) => s.id)).toContain(m.shop.id);
		expect(await detail()).toMatchObject({ isOpenNow: true, holiday: { from, to, note: null } });
	});

	it('a holiday that is over is not shown and does not close the shop', async () => {
		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: {
				holidayFrom: new Date(`${pkDay(-5)}T00:00:00Z`),
				holidayTo: new Date(`${pkDay(-1)}T00:00:00Z`),
			},
		});
		expect((await nearby()).map((s) => s.id)).toContain(m.shop.id);
		expect(await detail()).toMatchObject({ isOpenNow: true, holiday: null });
		const mine = await request(t.http).get('/v1/shop').set(m.owner.auth).expect(200);
		expect(mine.body.shop.holiday).toBeNull();
	});

	it('refuses dates in the wrong order, too long, or already past', async () => {
		await setHoliday({ from: pkDay(2), to: pkDay(1) }).expect(400);
		await setHoliday({ from: pkDay(0), to: pkDay(60) }).expect(400);
		await setHoliday({ from: pkDay(0), to: pkDay(59) }).expect(200);
		const past = await setHoliday({ from: pkDay(-3), to: pkDay(-1) }).expect(422);
		expect(past.body.error.code).toBe('HOLIDAY_IN_PAST');
		await setHoliday({ from: pkDay(0), to: pkDay(1), note: 'x'.repeat(121) }).expect(400);
	});

	it('only a shop owner can set a holiday, and only on their own shop', async () => {
		await request(t.http)
			.patch('/v1/shop')
			.set(m.buyer.auth)
			.send({ holiday: { from: pkDay(0), to: pkDay(1) } })
			.expect((r) => expect([403, 404]).toContain(r.status));
		const shop = await t.prisma.shop.findUniqueOrThrow({ where: { id: m.shop.id } });
		expect(shop.holidayFrom).toBeNull();
	});
});
