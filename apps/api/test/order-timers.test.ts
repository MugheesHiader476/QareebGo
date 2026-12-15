/**
 * Order timers not covered elsewhere (test plan P6): the 24-hour completion after delivery and the
 * reconciler that re-creates lost timers. A delivered order completes once, through the state machine
 * (event + outbox); a disputed order is never completed by the timer; firing twice is harmless.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { TimersService } from '../src/events/timers.service.js';
import { OrdersService } from '../src/orders/orders.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { drainOutbox, placedOrder, riderDelivered, selfDelivered } from './helpers/flows.js';
import { setupMarket } from './helpers/market.js';

describe('order timers: completion and reconciler (P6)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let oilId: string;
	beforeAll(async () => {
		t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
		oilId = (await m.product('cooking-oil', { pricePaisa: 50_000n })).id;
	});
	afterAll(async () => t.close());

	const complete = (id: string) =>
		t.app.get(TimersService).fire({ timer: 'order.complete', entityId: id, version: 1 });
	const status = async (id: string) =>
		(await t.prisma.order.findUniqueOrThrow({ where: { id } })).status;

	it('24 h after delivery the order completes once, with its event and outbox row', async () => {
		const self = await selfDelivered(t, m, oilId);
		const rider = await riderDelivered(t, m, oilId);
		for (const id of [self.id, rider.order.id]) {
			expect(await status(id)).toBe('DELIVERED');
			await complete(id);
			await complete(id); // a retried job changes nothing
			expect(await status(id)).toBe('COMPLETED');
			const events = await t.prisma.orderEvent.findMany({
				where: { orderId: id, toStatus: 'COMPLETED' },
			});
			expect(events).toHaveLength(1);
			expect(events[0]).toMatchObject({ fromStatus: 'DELIVERED', actorType: 'SYSTEM' });
			expect(
				await t.prisma.outboxEvent.count({
					where: { aggregateId: id, eventType: 'order.completed' },
				}),
			).toBe(1);
		}
		// The buyer can still see it, now completed.
		const view = await request(t.http).get(`/v1/orders/${self.id}`).set(m.buyer.auth).expect(200);
		expect(view.body.status).toBe('COMPLETED');
	});

	it('a complaint stops the completion; orders not yet delivered are left alone', async () => {
		const o = await selfDelivered(t, m, oilId);
		await request(t.http)
			.post(`/v1/orders/${o.id}/tickets`)
			.set(m.buyer.auth)
			.send({ category: 'MISSING_ITEM', message: 'One bottle was missing' })
			.expect(201);
		expect(await status(o.id)).toBe('DISPUTED');
		await complete(o.id);
		expect(await status(o.id)).toBe('DISPUTED');

		const placed = await placedOrder(t, m, oilId);
		await complete(placed.id);
		expect(await status(placed.id)).toBe('PLACED');
	});

	it('the reconciler re-creates timers for every open and delivered order (lost Redis jobs)', async () => {
		await drainOutbox(t);
		const placed = await t.prisma.order.count({ where: { status: 'PLACED' } });
		const delivered = await t.prisma.order.count({ where: { status: 'DELIVERED' } });
		const fresh = await selfDelivered(t, m, oilId);
		await t.redis.client.flushdb(); // every scheduled job is gone
		const n = await t.app.get(OrdersService).reconcileTimers();
		expect(n).toBe(2 * placed + delivered + 1);
		// …and the re-created completion still does its job.
		await complete(fresh.id);
		expect(await status(fresh.id)).toBe('COMPLETED');
	});
});
