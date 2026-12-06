/**
 * Checkout, orders and shop order handling (tasks 3.3, 3.4) + staff orders (3.8).
 * Acceptance: concurrency tests (double submit, stock race) pass.
 */
import { DEFAULT_DELIVERY_FEE_RULES, deliveryFee } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { TimersService } from '../src/events/timers.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createShop } from './helpers/catalog.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { BUYER_POINT, SHOP_POINT, setupMarket } from './helpers/market.js';

describe('orders', () => {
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

	const quote = (
		items: { productId: string; quantity: number }[],
		auth = m.buyer.auth,
		addressId = m.addressId,
	) =>
		request(t.http)
			.post('/v1/checkout/quote')
			.set(auth)
			.send({ shopId: m.shop.id, items, addressId });
	const place = (quoteId: string, key = `key-${quoteId}`, auth = m.buyer.auth) =>
		request(t.http)
			.post('/v1/orders')
			.set(auth)
			.set('Idempotency-Key', key)
			.send({ quoteId, paymentMethod: 'COD' });

	async function order(items: { productId: string; quantity: number }[]) {
		const q = await quote(items).expect(200);
		return (await place(q.body.quoteId).expect(201)).body as {
			id: string;
			orderNo: string;
			totalPaisa: number;
		};
	}

	describe('quote (all prices from the server)', () => {
		it('prices items, delivery fee and total; the app cannot send prices', async () => {
			const oil = await m.product('cooking-oil', { pricePaisa: 60_000n });
			const sugar = await m.product('sugar', { pricePaisa: 15_500n });
			const res = await quote([
				{ productId: oil.id, quantity: 2 },
				{ productId: sugar.id, quantity: 1 },
			]).expect(200);
			expect(res.body).toMatchObject({
				itemsSubtotalPaisa: 135_500,
				serviceFeePaisa: 0,
				vehicleClass: 'BIKE',
				canOrder: true,
				problems: [],
			});
			// Same formula the plan defines (bike defaults, road factor 1.3, night surcharge after 21:00).
			const expected = deliveryFee({
				pickup: SHOP_POINT,
				drop: BUYER_POINT,
				rule: DEFAULT_DELIVERY_FEE_RULES.BIKE,
				at: new Date(),
			});
			expect(res.body.deliveryFeePaisa).toBe(expected.feePaisa);
			expect(res.body.totalPaisa).toBe(135_500 + res.body.deliveryFeePaisa);
			await request(t.http)
				.post('/v1/checkout/quote')
				.set(m.buyer.auth)
				.send({
					shopId: m.shop.id,
					items: [{ productId: oil.id, quantity: 1, pricePaisa: 1 }],
					addressId: m.addressId,
				})
				.expect(400);
		});

		it('flags a closed shop, minimum order, sold-out items and out-of-range addresses', async () => {
			const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 1 });
			await t.prisma.shop.update({
				where: { id: m.shop.id },
				data: { isOpen: false, minOrderPaisa: 999_999n },
			});
			const res = await quote([{ productId: oil.id, quantity: 3 }]).expect(200);
			expect(res.body.canOrder).toBe(false);
			expect(res.body.problems).toEqual(
				expect.arrayContaining(['SHOP_CLOSED', 'BELOW_MINIMUM', 'ITEMS_UNAVAILABLE']),
			);
			expect(res.body.lines[0]).toMatchObject({ available: false, maxQuantity: 1 });

			await t.prisma.shop.update({
				where: { id: m.shop.id },
				data: { isOpen: true, minOrderPaisa: 0n, maxDeliveryKm: 1 },
			});
			const far = await request(t.http)
				.post('/v1/me/addresses')
				.set(m.buyer.auth)
				.send({ landmarkText: 'Far village', lat: 31.6, lng: 74.35 })
				.expect(201);
			const out = await quote(
				[{ productId: oil.id, quantity: 1 }],
				m.buyer.auth,
				far.body.id,
			).expect(200);
			expect(out.body.problems).toContain('OUT_OF_RANGE');
		});

		it('a shop outside its working hours is closed even when not paused', async () => {
			const oil = await m.product('cooking-oil');
			await t.prisma.shopHours.createMany({
				data: Array.from({ length: 7 }, (_, weekday) => ({
					shopId: m.shop.id,
					weekday,
					opensAt: '03:00',
					closesAt: '03:01',
				})),
			});
			const res = await quote([{ productId: oil.id, quantity: 1 }]).expect(200);
			expect(res.body.problems).toContain('SHOP_CLOSED');
		});

		it('another buyer’s address is not usable (404)', async () => {
			const oil = await m.product('cooking-oil');
			const other = await loginAs(t, '03001110003');
			await quote([{ productId: oil.id, quantity: 1 }], other.auth).expect(404);
		});
	});

	describe('placing an order', () => {
		it('creates the order with item snapshots, 5 % commission per item, history and an event', async () => {
			const oil = await m.product('cooking-oil', { pricePaisa: 60_000n, name: 'Dalda 1L' });
			const created = await order([{ productId: oil.id, quantity: 2 }]);
			expect(created).toMatchObject({
				status: 'PLACED',
				paymentMethod: 'COD',
				deliveryCode: null,
				canCancel: true,
			});
			expect(created.orderNo).toMatch(/^QG-\d{6}$/);
			const row = await t.prisma.order.findUniqueOrThrow({
				where: { id: created.id },
				include: { items: true, events: true },
			});
			expect(row.items[0]).toMatchObject({
				nameSnapshot: 'Dalda 1L',
				quantity: 2,
				commissionBps: 500,
			});
			expect(Number(row.items[0]?.commissionPaisa)).toBe(6_000);
			expect(Number(row.commissionPaisa)).toBe(6_000);
			expect(row.events.map((e) => e.toStatus)).toEqual(['PLACED']);
			expect(row.deliveryCodeEnc).not.toBeNull();
			expect(
				await t.prisma.outboxEvent.count({
					where: { eventType: 'order.placed', aggregateId: created.id },
				}),
			).toBe(1);
		});

		it('needs an Idempotency-Key; the same key returns the same order (double tap)', async () => {
			const oil = await m.product('cooking-oil');
			const q = await quote([{ productId: oil.id, quantity: 1 }]).expect(200);
			await request(t.http)
				.post('/v1/orders')
				.set(m.buyer.auth)
				.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
				.expect(400);
			const first = await place(q.body.quoteId, 'tap-key-0000000001').expect(201);
			const second = await place(q.body.quoteId, 'tap-key-0000000001').expect(201);
			expect(second.body.id).toBe(first.body.id);
			expect(await t.prisma.order.count()).toBe(1);
			const reused = await request(t.http)
				.post('/v1/orders')
				.set(m.buyer.auth)
				.set('Idempotency-Key', 'tap-key-0000000001')
				.send({ quoteId: q.body.quoteId, paymentMethod: 'COD', note: 'different' })
				.expect(422);
			expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
		});

		it('parallel double submit with one key makes exactly one order', async () => {
			const oil = await m.product('cooking-oil');
			const q = await quote([{ productId: oil.id, quantity: 1 }]).expect(200);
			const results = await Promise.all(
				Array.from({ length: 5 }, () => place(q.body.quoteId, 'same-key-000000001')),
			);
			expect(await t.prisma.order.count()).toBe(1);
			for (const r of results) expect([201, 409]).toContain(r.status);
			expect(results.some((r) => r.status === 201)).toBe(true);
		});

		it('stock race: two buyers, one last item → one order, the other OUT_OF_STOCK', async () => {
			const last = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 1 });
			const other = await loginAs(t, '03001110003');
			const otherAddress = await request(t.http)
				.post('/v1/me/addresses')
				.set(other.auth)
				.send({ landmarkText: 'Near school', lat: 31.53, lng: 74.351 })
				.expect(201);
			const q1 = await quote([{ productId: last.id, quantity: 1 }]).expect(200);
			const q2 = await quote(
				[{ productId: last.id, quantity: 1 }],
				other.auth,
				otherAddress.body.id,
			).expect(200);
			const results = await Promise.all([
				place(q1.body.quoteId),
				place(q2.body.quoteId, 'other-key-00000001', other.auth),
			]);
			expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
			expect(results.find((r) => r.status === 409)?.body.error.code).toBe('OUT_OF_STOCK');
			const after = await t.prisma.product.findUniqueOrThrow({ where: { id: last.id } });
			expect(after).toMatchObject({ stockQty: 0, inStock: false });
		});

		it('a price change after the quote is caught (QUOTE_CHANGED); an expired quote too', async () => {
			const oil = await m.product('cooking-oil', { pricePaisa: 60_000n });
			const q = await quote([{ productId: oil.id, quantity: 1 }]).expect(200);
			await t.prisma.product.update({ where: { id: oil.id }, data: { pricePaisa: 65_000n } });
			expect((await place(q.body.quoteId).expect(409)).body.error.code).toBe('QUOTE_CHANGED');
			await t.redis.client.del(`quote:${q.body.quoteId}`);
			expect((await place(q.body.quoteId, 'another-key-0000001').expect(409)).body.error.code).toBe(
				'QUOTE_EXPIRED',
			);
		});
	});

	describe('shop handling (3.4)', () => {
		it('accept → packed → shop delivers with the buyer’s code → delivered', async () => {
			const oil = await m.product('cooking-oil');
			const o = await order([{ productId: oil.id, quantity: 3 }]);
			const list = await request(t.http)
				.get('/v1/shop/orders?tab=new')
				.set(m.owner.auth)
				.expect(200);
			expect(list.body.items[0]).toMatchObject({ id: o.id, actions: ['accept', 'reject'] });
			expect(list.body.items[0].buyer.phone).toBe('+923001110002');
			expect(list.body.items[0].respondWithinSec).toBeGreaterThan(200);

			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 20 })
				.expect(200);
			await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
			const mine = await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200);
			expect(mine.body).toMatchObject({
				status: 'READY_FOR_PICKUP',
				prepMinutes: 20,
				canCancel: false,
			});
			// Rider delivery is still possible: the code stays hidden until the parcel leaves the shop.
			expect(mine.body.deliveryCode).toBeNull();

			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/self-deliver`)
				.set(m.owner.auth)
				.expect(200);
			const out = await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200);
			expect(out.body.deliveryCode).toMatch(/^\d{4}$/);
			mine.body.deliveryCode = out.body.deliveryCode;
			const wrong = await request(t.http)
				.post(`/v1/shop/orders/${o.id}/delivered`)
				.set(m.owner.auth)
				.send({ code: mine.body.deliveryCode === '0000' ? '1111' : '0000' })
				.expect(422);
			expect(wrong.body.error).toMatchObject({ code: 'CODE_INVALID', details: { triesLeft: 4 } });
			const done = await request(t.http)
				.post(`/v1/shop/orders/${o.id}/delivered`)
				.set(m.owner.auth)
				.send({ code: mine.body.deliveryCode })
				.expect(200);
			expect(done.body).toMatchObject({
				status: 'DELIVERED',
				paymentStatus: 'COLLECTED',
				fulfilment: 'SHOP_DELIVERY',
			});
			expect(done.body.buyer.phone).toBeNull(); // phone hidden once the order is over
			expect(done.body.timeline.map((e: { toStatus: string }) => e.toStatus)).toEqual([
				'PLACED',
				'CONFIRMED',
				'READY_FOR_PICKUP',
				'OUT_FOR_DELIVERY',
				'DELIVERED',
			]);
			expect((await t.prisma.product.findUniqueOrThrow({ where: { id: oil.id } })).soldCount).toBe(
				3,
			);
		});

		it('reject and cancel give tracked stock back; buyer can cancel only before packing', async () => {
			const p = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 5 });
			const a = await order([{ productId: p.id, quantity: 2 }]);
			expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(3);
			await request(t.http)
				.post(`/v1/shop/orders/${a.id}/reject`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OUT_OF_STOCK' })
				.expect(200);
			expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(5);

			const b = await order([{ productId: p.id, quantity: 1 }]);
			await request(t.http)
				.post(`/v1/orders/${b.id}/cancel`)
				.set(m.buyer.auth)
				.send({ reasonCode: 'CHANGED_MIND' })
				.expect(200);
			expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(5);

			const c = await order([{ productId: p.id, quantity: 1 }]);
			await request(t.http)
				.post(`/v1/shop/orders/${c.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 15 })
				.expect(200);
			await request(t.http).post(`/v1/shop/orders/${c.id}/ready`).set(m.owner.auth).expect(200);
			const late = await request(t.http)
				.post(`/v1/orders/${c.id}/cancel`)
				.set(m.buyer.auth)
				.send({ reasonCode: 'TOO_SLOW' })
				.expect(409);
			expect(late.body.error.code).toBe('ORDER_NOT_ALLOWED');
			await request(t.http)
				.post(`/v1/shop/orders/${c.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 15 })
				.expect(409);
		});

		it('the shop that does not answer in time loses the order (auto-cancel, stock back)', async () => {
			const p = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 2 });
			const o = await order([{ productId: p.id, quantity: 2 }]);
			const timers = t.app.get(TimersService);
			await timers.fire({ timer: 'order.shop-reminder', entityId: o.id, version: 1 });
			expect(await t.prisma.outboxEvent.count({ where: { eventType: 'order.reminder' } })).toBe(1);
			await timers.fire({ timer: 'order.shop-timeout', entityId: o.id, version: 1 });
			const row = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
			expect(row).toMatchObject({
				status: 'CANCELLED',
				cancelReasonCode: 'SHOP_TIMEOUT',
				cancelledBy: 'SYSTEM',
			});
			expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(2);
			// Firing again (e.g. after a restart) changes nothing.
			await timers.fire({ timer: 'order.shop-timeout', entityId: o.id, version: 1 });
			expect(await t.prisma.orderEvent.count({ where: { orderId: o.id } })).toBe(2);
			expect((await timers.reconcileAll()).orders).toBe(0);
		});

		it('another buyer or another shop gets 404 for every order action (cross-tenant)', async () => {
			const oil = await m.product('cooking-oil');
			const o = await order([{ productId: oil.id, quantity: 1 }]);
			const intruder = await loginAs(t, '03001110003');
			await expectNotYours(t, 'get', `/v1/orders/${o.id}`, intruder.accessToken);
			await expectNotYours(t, 'post', `/v1/orders/${o.id}/cancel`, intruder.accessToken, {
				reasonCode: 'OTHER',
			});
			await createShop(t.prisma, intruder.userId, m.district.id);
			await expectNotYours(t, 'get', `/v1/shop/orders/${o.id}`, intruder.accessToken);
			await expectNotYours(t, 'post', `/v1/shop/orders/${o.id}/accept`, intruder.accessToken, {
				prepMinutes: 10,
			});
			// Every other shop action and the money/complaint routes on the same order (6.1 IDOR review).
			const shopActions: [string, object | undefined][] = [
				['reject', { reasonCode: 'OUT_OF_STOCK' }],
				['ready', undefined],
				['cancel', { reasonCode: 'OUT_OF_STOCK' }],
				['self-deliver', undefined],
				['delivered', { code: '1234' }],
				['failed', { reasonCode: 'OTHER' }],
				['returned', undefined],
				['dispatch/retry', { bumpPaisa: 0 }],
				['dispatch/cancel', undefined],
				['rider-cash', undefined],
			];
			for (const [action, body] of shopActions)
				await expectNotYours(
					t,
					'post',
					`/v1/shop/orders/${o.id}/${action}`,
					intruder.accessToken,
					body,
				);
			await expectNotYours(t, 'get', `/v1/orders/${o.id}/after-sales`, intruder.accessToken);
			await expectNotYours(t, 'post', `/v1/orders/${o.id}/tickets`, intruder.accessToken, {
				category: 'OTHER',
				message: 'not my order at all',
			});
			expect(
				(await request(t.http).get('/v1/orders').set(intruder.auth).expect(200)).body.items,
			).toEqual([]);
		});
	});

	describe('staff orders board (3.8)', () => {
		it('counts, stuck orders, detail and an audited cancel; permissions apply', async () => {
			const oil = await m.product('cooking-oil');
			const o = await order([{ productId: oil.id, quantity: 1 }]);
			await t.prisma.order.update({
				where: { id: o.id },
				data: { placedAt: new Date(Date.now() - 20 * 60_000) },
			});
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			const counts = await request(t.http)
				.get('/v1/admin/orders/counts')
				.set(support.auth)
				.expect(200);
			expect(counts.body).toMatchObject({ PLACED: 1, STUCK: 1 });
			const stuck = await request(t.http)
				.get('/v1/admin/orders?stuck=true')
				.set(support.auth)
				.expect(200);
			expect(stuck.body.items[0]).toMatchObject({ id: o.id, stuck: true });
			await request(t.http)
				.post(`/v1/admin/orders/${o.id}/cancel`)
				.set(support.auth)
				.send({ reasonCode: 'X', note: 'test' })
				.expect(403);

			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			const detail = await request(t.http)
				.get(`/v1/admin/orders/${o.id}`)
				.set(ops.auth)
				.expect(200);
			expect(detail.body).toMatchObject({
				canCancel: true,
				buyer: { phoneMasked: '*********0002' },
			});
			const cancelled = await request(t.http)
				.post(`/v1/admin/orders/${o.id}/cancel`)
				.set(ops.auth)
				.send({ reasonCode: 'SHOP_UNREACHABLE', note: 'Shop phone off' })
				.expect(200);
			expect(cancelled.body.status).toBe('CANCELLED');
			expect(await t.prisma.auditLog.count({ where: { action: 'order.cancel' } })).toBe(1);
			await request(t.http).get('/v1/admin/orders').set(m.buyer.auth).expect(401);
		});
	});
	describe('shop self-delivery that fails (QA-M12: success path of failed/returned)', () => {
		it('out for delivery → failed (buyer unreachable) → returned to shop; stock comes back; events recorded', async () => {
			const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 10 });
			const o = await order([{ productId: oil.id, quantity: 2 }]);
			const stock = async () =>
				(await t.prisma.product.findUniqueOrThrow({ where: { id: oil.id } })).stockQty;
			expect(await stock()).toBe(8);
			const act = (path: string, body?: object) =>
				request(t.http)
					.post(`/v1/shop/orders/${o.id}/${path}`)
					.set(m.owner.auth)
					.send(body ?? {});
			await act('accept', { prepMinutes: 10 }).expect(200);
			await act('ready').expect(200);
			await act('self-deliver').expect(200);
			await act('failed', { reasonCode: 'NOT_A_REASON' }).expect(400);
			const failed = await act('failed', { reasonCode: 'BUYER_UNREACHABLE' }).expect(200);
			expect(failed.body.status).toBe('DELIVERY_FAILED');
			expect(await stock()).toBe(8);
			const back = await act('returned').expect(200);
			expect(back.body.status).toBe('RETURNED');
			expect(await stock()).toBe(10);
			await act('returned').expect(409);
			const events = await t.prisma.orderEvent.findMany({
				where: { orderId: o.id },
				orderBy: { createdAt: 'asc' },
			});
			expect(events.slice(-2).map((e) => [e.toStatus, e.actorType])).toEqual([
				['DELIVERY_FAILED', 'SHOP'],
				['RETURNED', 'SHOP'],
			]);
		});
	});
});
