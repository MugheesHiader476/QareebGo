/**
 * Auto-accept (doc 18 §2.1, D-095): only proven shops may switch it on; orders are accepted
 * through the state machine in the placing transaction; nightly switch-off; staff switch-off.
 */
import { AUTO_ACCEPT_RULES } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { ShopReliabilityService, nextReviewAt } from '../src/shops/reliability.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

type Outcome = 'delivered' | 'kept' | 'rejected' | 'timeout' | 'shop-cancelled' | 'buyer-cancelled';

describe('auto-accept (D-095)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let seq = 0;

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

	/** Past orders for the shop's record (not through the API: only the outcome columns matter). */
	async function history(outcome: Outcome, count: number, daysAgo = 1) {
		const placedAt = new Date(Date.now() - daysAgo * 86_400_000);
		for (let i = 0; i < count; i++) {
			seq++;
			const status = {
				delivered: 'COMPLETED',
				kept: 'CONFIRMED',
				rejected: 'REJECTED',
				timeout: 'CANCELLED',
				'shop-cancelled': 'CANCELLED',
				'buyer-cancelled': 'CANCELLED',
			}[outcome] as 'COMPLETED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';
			await t.prisma.order.create({
				data: {
					orderNo: `QG-H${String(seq).padStart(6, '0')}`,
					buyerUserId: m.buyer.userId,
					shopId: m.shop.id,
					districtId: m.district.id,
					status,
					addressSnapshot: { landmarkText: 'x' },
					deliveryLat: 31.53,
					deliveryLng: 74.35,
					fulfilment: 'SHOP_DELIVERY',
					itemsSubtotalPaisa: 10_000n,
					totalPaisa: 10_000n,
					paymentMethod: 'COD',
					idempotencyKey: `history-${seq}`,
					placedAt,
					confirmedAt: ['delivered', 'kept', 'shop-cancelled'].includes(outcome) ? placedAt : null,
					deliveredAt: outcome === 'delivered' ? placedAt : null,
					cancelledBy:
						outcome === 'shop-cancelled'
							? 'SHOP'
							: outcome === 'buyer-cancelled'
								? 'BUYER'
								: outcome === 'timeout'
									? 'SYSTEM'
									: null,
					cancelReasonCode: outcome === 'timeout' ? 'SHOP_TIMEOUT' : null,
				},
			});
		}
	}

	const settings = (body: object) => request(t.http).patch('/v1/shop').set(m.owner.auth).send(body);
	const myShop = async () =>
		(await request(t.http).get('/v1/shop').set(m.owner.auth).expect(200)).body.shop;

	async function placeOrder() {
		const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 5 });
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 2 }],
				addressId: m.addressId,
			})
			.expect(200);
		const placed = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `k-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		return { order: placed.body as { id: string; status: string }, oil };
	}

	async function drainOutbox() {
		const bus = t.app.get(EventBus);
		for (const r of await t.prisma.outboxEvent.findMany({ orderBy: { id: 'asc' } }))
			await bus.dispatch({
				eventId: r.id,
				aggregateType: r.aggregateType,
				aggregateId: r.aggregateId,
				eventType: r.eventType,
				payload: r.payload as Record<string, unknown>,
				occurredAt: r.createdAt.toISOString(),
			});
	}

	it('a new shop sees its progress and cannot switch it on', async () => {
		const shop = await myShop();
		expect(shop.autoAccept).toBe(false);
		expect(shop.autoAcceptCheck).toEqual({
			allowed: false,
			deliveredCount: 0,
			acceptanceRateBps: null,
			minDelivered: AUTO_ACCEPT_RULES.minDelivered,
			minAcceptanceBps: AUTO_ACCEPT_RULES.minAcceptanceBps,
			staffBlockedUntil: null,
		});
		const res = await settings({ autoAccept: true }).expect(422);
		expect(res.body.error.code).toBe('AUTO_ACCEPT_NOT_ALLOWED');
	});

	it('counts kept and dropped orders over the last 30 days only', async () => {
		await history('delivered', 20);
		await history('rejected', 1);
		await history('timeout', 1);
		await history('shop-cancelled', 1);
		await history('buyer-cancelled', 5); // not the shop's decision: ignored
		await history('rejected', 10, 40); // too old: ignored
		const s = (await t.app.get(ShopReliabilityService).stats([m.shop.id])).get(m.shop.id);
		expect(s).toEqual({ deliveredCount: 20, keptCount: 20, droppedCount: 3 });
		const check = await t.app.get(ShopReliabilityService).check(m.shop.id);
		expect(check).toMatchObject({ allowed: false, acceptanceRateBps: 8_695 });
	});

	it('20 delivered and ≥ 90 %: switch on; a new order is accepted at once and rings once', async () => {
		await history('delivered', 20);
		await history('rejected', 2); // 20 / 22 = 90.9 %
		expect((await myShop()).autoAcceptCheck.allowed).toBe(true);
		const on = await settings({ autoAccept: true }).expect(200);
		expect(on.body.shop.autoAccept).toBe(true);

		const { order, oil } = await placeOrder();
		expect(order.status).toBe('CONFIRMED');
		const row = await t.prisma.order.findUniqueOrThrow({
			where: { id: order.id },
			include: { events: { orderBy: { createdAt: 'asc' } } },
		});
		expect(row.prepMinutes).toBe(AUTO_ACCEPT_RULES.prepMinutes);
		expect(row.events.map((e) => [e.toStatus, e.actorType, e.reason])).toEqual([
			['PLACED', 'BUYER', null],
			['CONFIRMED', 'SYSTEM', 'AUTO_ACCEPT'],
		]);
		// Stock was taken once, at order time.
		expect((await t.prisma.product.findUniqueOrThrow({ where: { id: oil.id } })).stockQty).toBe(3);
		const events = await t.prisma.outboxEvent.findMany({
			where: { aggregateId: order.id },
			orderBy: { id: 'asc' },
		});
		expect(events.map((e) => e.eventType)).toEqual(['order.placed', 'order.confirmed']);
		expect(events[0]?.payload).toMatchObject({ autoAccepted: true });

		await drainOutbox();
		const shopInbox = await t.prisma.notification.findMany({ where: { userId: m.owner.userId } });
		// 3 left after this order: the shop is also told stock is running low (D-105).
		expect(shopInbox.map((n) => n.type).sort()).toEqual(['lowStockShop', 'orderAutoAcceptedShop']);
		const buyerInbox = await t.prisma.notification.findMany({ where: { userId: m.buyer.userId } });
		expect(buyerInbox.map((n) => n.type).sort()).toEqual([
			'orderConfirmedBuyer',
			'orderPlacedBuyer',
		]);

		// Nothing to answer any more: the shop's accept is refused as a state conflict.
		await request(t.http)
			.post(`/v1/shop/orders/${order.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 10 })
			.expect(409);
	});

	it('the nightly review switches it off below 90 % and tells the owner; no data keeps it', async () => {
		const svc = t.app.get(ShopReliabilityService);
		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { autoAccept: true } });
		expect(await svc.reviewAutoAccept()).toBe(0); // no decided orders yet: keep
		await history('kept', 8);
		await history('shop-cancelled', 2); // 80 %
		expect(await svc.reviewAutoAccept()).toBe(1);
		expect(await svc.reviewAutoAccept()).toBe(0); // already off
		expect((await myShop()).autoAccept).toBe(false);
		await drainOutbox();
		const inbox = await t.prisma.notification.findMany({ where: { userId: m.owner.userId } });
		expect(inbox.map((n) => n.type)).toEqual(['autoAcceptStopped']);
	});

	it('the review runs at 02:00 Pakistan time', () => {
		// 2026-11-18 01:00 PK = 2026-11-17 20:00 UTC → same night 02:00 PK = 21:00 UTC.
		expect(nextReviewAt(new Date('2026-11-17T20:00:00Z')).toISOString()).toBe(
			'2026-11-17T21:00:00.000Z',
		);
		// 03:00 PK → next night.
		expect(nextReviewAt(new Date('2026-11-17T22:00:00Z')).toISOString()).toBe(
			'2026-11-18T21:00:00.000Z',
		);
	});

	it('turning it off is always allowed for the owner', async () => {
		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { autoAccept: true } });
		const off = await settings({ autoAccept: false }).expect(200);
		expect(off.body.shop.autoAccept).toBe(false);
	});

	it('staff with orders.manage switch it off (audited, owner told); others are refused', async () => {
		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { autoAccept: true } });
		const support = await loginAdmin(t, 'support@test.local', 'SUPPORT');
		await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/auto-accept/off`)
			.set(support.auth)
			.send({ reason: 'Many complaints' })
			.expect(403);
		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		await request(t.http)
			.post(`/v1/admin/shops/00000000-0000-7000-8000-000000000000/auto-accept/off`)
			.set(ops.auth)
			.send({ reason: 'Many complaints' })
			.expect(404);
		const res = await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/auto-accept/off`)
			.set(ops.auth)
			.send({ reason: 'Many complaints' })
			.expect(200);
		expect(res.body).toEqual({ shopId: m.shop.id, autoAccept: false });
		const audit = await t.prisma.auditLog.findFirst({ where: { action: 'shop.auto_accept_off' } });
		expect(audit?.entityId).toBe(m.shop.id);
		await drainOutbox();
		const inbox = await t.prisma.notification.findMany({ where: { userId: m.owner.userId } });
		expect(inbox.map((n) => n.type)).toEqual(['autoAcceptStoppedByStaff']);
		// A shop owner cannot call the staff route at all.
		await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/auto-accept/off`)
			.set(m.owner.auth)
			.send({ reason: 'Many complaints' })
			.expect((r) => expect([401, 403]).toContain(r.status));
	});

	it('staff switch-off sticks: the owner cannot switch it back on for 30 days', async () => {
		await history('delivered', AUTO_ACCEPT_RULES.minDelivered);
		await settings({ autoAccept: true }).expect(200);
		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/auto-accept/off`)
			.set(ops.auth)
			.send({ reason: 'Packing wrong items' })
			.expect(200);
		const blocked = await settings({ autoAccept: true }).expect(422);
		expect(blocked.body.error.code).toBe('AUTO_ACCEPT_NOT_ALLOWED');
		const shop = await myShop();
		expect(shop.autoAcceptCheck.allowed).toBe(false);
		expect(Date.parse(shop.autoAcceptCheck.staffBlockedUntil)).toBeGreaterThan(
			Date.now() + 29 * 86_400_000,
		);
		// 30 days later the owner may switch it on again.
		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { autoAcceptStaffOffAt: new Date(Date.now() - 31 * 86_400_000) },
		});
		await settings({ autoAccept: true }).expect(200);
		expect((await myShop()).autoAcceptCheck.staffBlockedUntil).toBeNull();
	});

	it('staff limited to another district cannot switch off this shop', async () => {
		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { autoAccept: true } });
		const other = await createDistrict(t.prisma, 'other-district');
		const ops = await loginAdmin(t, 'ops-other@test.local', 'OPS', [other.id]);
		await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/auto-accept/off`)
			.set(ops.auth)
			.send({ reason: 'Many complaints' })
			.expect(404);
		expect((await myShop()).autoAccept).toBe(true);
	});

	it('auto-accepted orders count by how they end, so a careless shop is switched off', async () => {
		await history('delivered', AUTO_ACCEPT_RULES.minDelivered);
		await settings({ autoAccept: true }).expect(200);
		// Three auto-accepted orders that staff then cancelled (the shop never packed them).
		for (let i = 0; i < 3; i++) {
			const { order } = await placeOrder();
			expect(order.status).toBe('CONFIRMED');
			await t.prisma.order.update({
				where: { id: order.id },
				data: { status: 'CANCELLED', cancelledBy: 'ADMIN', cancelReasonCode: 'SHOP_NOT_PREPARING' },
			});
		}
		// One more that the buyer cancelled: not the shop's fault, not counted.
		const { order: last } = await placeOrder();
		await t.prisma.order.update({
			where: { id: last.id },
			data: { status: 'CANCELLED', cancelledBy: 'BUYER', cancelReasonCode: 'CHANGED_MIND' },
		});
		const check = await t.app.get(ShopReliabilityService).check(m.shop.id);
		// 20 kept, 3 dropped → 86.9 %.
		expect(check.acceptanceRateBps).toBe(Math.floor((20 * 10_000) / 23));
		expect(await t.app.get(ShopReliabilityService).reviewAutoAccept()).toBe(1);
		expect((await myShop()).autoAccept).toBe(false);
	});
});
