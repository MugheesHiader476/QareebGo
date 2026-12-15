/**
 * Permanent delivery history (audit API-002, API-005, OQ-5; D-112, D-116):
 *  - every delivery status change writes a delivery_events row in the same transaction, with who did it
 *    and which rider was on the job before and after (who accepted, dropped, failed, returned);
 *  - accept goes through the state machine; the shop asking again re-uses the cancelled row as a real
 *    CANCELLED → SEARCHING move;
 *  - the rows are append-only and the 7-day outbox cleanup does not touch them;
 *  - the migration's backfill copies the delivery status events the outbox still holds;
 *  - only staff see the history, and only in their districts.
 */
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { ReconciliationService } from '../src/money/reconciliation.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { MaintenanceService } from '../src/worker/maintenance.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { uploadPhoto } from './helpers/files.js';
import {
	drainOutbox,
	onlineRider,
	packedOrder,
	riderAssigned,
	riderDelivered,
} from './helpers/flows.js';
import { BUYER_POINT, SHOP_POINT, setupMarket } from './helpers/market.js';

describe('permanent delivery history (API-002, D-112, D-116)', () => {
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

	const history = (deliveryId: string) =>
		t.prisma.deliveryEvent.findMany({
			where: { deliveryId },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
		});
	const requestRider = (orderId: string) =>
		request(t.http)
			.post(`/v1/shop/orders/${orderId}/request-rider`)
			.set(m.owner.auth)
			.send({ sizeClass: 'M', cashToCollectPaisa: 0 });

	it('a delivered job has one row per step, each with its outbox event, rider and actor', async () => {
		const p = await m.product('rice');
		const a = await riderDelivered(t, m, p.id);
		const rows = await history(a.deliveryId);
		expect(rows.map((r) => [r.fromStatus, r.toStatus, r.actorType])).toEqual([
			[null, 'SEARCHING', 'SHOP'],
			['SEARCHING', 'ASSIGNED', 'RIDER'],
			['ASSIGNED', 'AT_PICKUP', 'RIDER'],
			['AT_PICKUP', 'PICKED_UP', 'RIDER'],
			['PICKED_UP', 'AT_DROP', 'RIDER'],
			['AT_DROP', 'DELIVERED', 'RIDER'],
		]);
		const riderUser = (await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.rider.id } }))
			.userId;
		expect(rows[0]).toMatchObject({ actorId: m.owner.userId, riderId: null, orderId: a.order.id });
		for (const r of rows.slice(1))
			expect(r).toMatchObject({ actorId: riderUser, riderId: a.rider.id });
		expect(rows[1]?.previousRiderId).toBeNull();
		// Every status row has the matching outbox event (written in the same transaction).
		const outbox = await t.prisma.outboxEvent.findMany({
			where: { aggregateId: a.deliveryId, eventType: { not: 'delivery.offers' } },
			orderBy: { id: 'asc' },
		});
		expect(outbox.map((o) => o.eventType)).toEqual(
			rows.map((r) => `delivery.${r.toStatus.toLowerCase()}`),
		);
	});

	it('a drop records which rider gave the job back and why', async () => {
		const p = await m.product('rice');
		const a = await riderAssigned(t, m, p.id);
		await request(t.http)
			.post(`/v1/deliveries/${a.deliveryId}/drop`)
			.set(a.auth)
			.send({ reasonCode: 'VEHICLE_PROBLEM' })
			.expect(204);
		const drop = (await history(a.deliveryId)).find(
			(r) => r.fromStatus === 'ASSIGNED' && r.toStatus === 'SEARCHING',
		);
		expect(drop).toMatchObject({
			actorType: 'RIDER',
			riderId: null,
			previousRiderId: a.rider.id,
			reason: 'VEHICLE_PROBLEM',
		});
	});

	it('asking for a rider again re-uses the cancelled row through the state machine (OQ-5)', async () => {
		const p = await m.product('rice');
		const o = await packedOrder(t, m, p.id);
		await requestRider(o.id).expect(200);
		const first = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/dispatch/cancel`)
			.set(m.owner.auth)
			.expect(200);
		await requestRider(o.id).expect(200);
		const again = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		expect(again.id).toBe(first.id);
		// With no rider nearby the first search may end NO_RIDER_FOUND before the shop cancels it.
		const rows = (await history(first.id)).map((r) => [
			r.fromStatus,
			r.toStatus,
			r.actorType,
			r.reason,
		]);
		const searchEnded = rows[1]?.[1] === 'NO_RIDER_FOUND';
		const asked = rows.findIndex((r) => r[3] === 'SHOP_ASKED_AGAIN');
		expect(rows.slice(0, asked + 1)).toEqual([
			[null, 'SEARCHING', 'SHOP', null],
			...(searchEnded ? [['SEARCHING', 'NO_RIDER_FOUND', 'SYSTEM', null]] : []),
			[searchEnded ? 'NO_RIDER_FOUND' : 'SEARCHING', 'CANCELLED', 'SHOP', 'SHOP_CANCELLED_SEARCH'],
			['CANCELLED', 'SEARCHING', 'SHOP', 'SHOP_ASKED_AGAIN'],
		]);
		// A third tap while it searches: still one row, 409.
		expect((await requestRider(o.id).expect(409)).body.error.code).toBe('DELIVERY_EXISTS');
	});

	it('a re-requested job (cancelled → searching → delivered) posts commission and delivery cut once', async () => {
		const p = await m.product('rice');
		const o = await packedOrder(t, m, p.id);
		// First request with no rider online; the shop gives up, then asks again once a rider is there.
		await requestRider(o.id).expect(200);
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/dispatch/cancel`)
			.set(m.owner.auth)
			.expect(200);
		await drainOutbox(t);
		const r = await onlineRider(t, m, '03002220003');
		await requestRider(o.id).expect(200);
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/accept`)
			.set(r.auth)
			.set('Idempotency-Key', 'rerequest-ledger-0000001')
			.expect(200);
		const pickupCode = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth)).body
			.delivery.pickupCode;
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/pickup`)
			.set(r.auth)
			.send({ code: pickupCode, photoFileId: await uploadPhoto(t, r.auth, 'PROOF'), ...SHOP_POINT })
			.expect(200);
		const buyerCode = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth)).body
			.deliveryCode;
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/deliver`)
			.set(r.auth)
			.send({
				code: buyerCode,
				photoFileId: await uploadPhoto(t, r.auth, 'PROOF'),
				cashCollectedPaisa: 0,
				...BUYER_POINT,
			})
			.expect(200);
		await drainOutbox(t);
		// The worker retries every event (as after a crash), then the nightly check runs.
		await t.prisma.outboxEvent.updateMany({ data: { publishedAt: null } });
		await drainOutbox(t);
		await t.app.get(ReconciliationService).run();

		const txns = await t.prisma.ledgerTransaction.findMany({
			where: { kind: { in: ['ORDER_DELIVERED', 'SHOP_DELIVERY_COMMISSION'] } },
			include: { entries: { include: { account: true } } },
		});
		expect(txns).toHaveLength(1);
		const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
		const job = await t.prisma.delivery.findUniqueOrThrow({ where: { id: d.id } });
		expect(job.status).toBe('DELIVERED');
		const c = Number(order.commissionPaisa);
		const cut = Number(job.platformDeliveryCutPaisa);
		expect(c).toBeGreaterThan(0);
		expect(cut).toBeGreaterThan(0);
		const amount = (code: string) =>
			Number(txns[0]?.entries.find((e) => e.account.code === code)?.amountPaisa ?? -1n);
		expect(txns[0]).toMatchObject({ kind: 'ORDER_DELIVERED', idempotencyKey: `delivered:${o.id}` });
		expect(amount(`SHOP:${m.shop.id}:PAYABLE`)).toBe(c + cut);
		expect(amount('PLATFORM:COMMISSION_REVENUE')).toBe(c);
		expect(amount('PLATFORM:DELIVERY_REVENUE')).toBe(cut);
	});

	it('two riders accepting at once: one wins, one ASSIGNED row (accept uses the state machine)', async () => {
		const p = await m.product('rice');
		const r1 = await onlineRider(t, m, '03002220001');
		const r2 = await onlineRider(t, m, '03002220002');
		const o = await packedOrder(t, m, p.id);
		await requestRider(o.id).expect(200);
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		const offered = await t.prisma.deliveryOffer.count({ where: { deliveryId: d.id } });
		expect(offered).toBe(2);
		const accept = (auth: Record<string, string>, key: string) =>
			request(t.http).post(`/v1/deliveries/${d.id}/accept`).set(auth).set('Idempotency-Key', key);
		const results = await Promise.all([
			accept(r1.auth, 'history-race-000000001'),
			accept(r2.auth, 'history-race-000000002'),
		]);
		expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(results.find((r) => r.status === 409)?.body.error.code).toBe('OFFER_TAKEN');
		const assigned = (await history(d.id)).filter((r) => r.toStatus === 'ASSIGNED');
		expect(assigned).toHaveLength(1);
		const winner = await t.prisma.delivery.findUniqueOrThrow({ where: { id: d.id } });
		expect(assigned[0]?.riderId).toBe(winner.riderId);
	});

	it('rows cannot be changed or deleted, and the outbox cleanup keeps them', async () => {
		const p = await m.product('rice');
		const a = await riderAssigned(t, m, p.id);
		await drainOutbox(t);
		const before = await history(a.deliveryId);
		expect(before.length).toBeGreaterThan(1);
		await expect(
			t.prisma
				.$executeRaw`UPDATE delivery_events SET reason = 'edited' WHERE delivery_id = ${a.deliveryId}::uuid`,
		).rejects.toThrow();
		await expect(
			t.prisma.$executeRaw`DELETE FROM delivery_events WHERE delivery_id = ${a.deliveryId}::uuid`,
		).rejects.toThrow();
		// Outbox rows published 8 days ago are purged; the history stays.
		await t.prisma.outboxEvent.updateMany({
			data: { publishedAt: new Date(Date.now() - 8 * 86_400_000) },
		});
		const cleaned = await new MaintenanceService(t.prisma).cleanup();
		expect(cleaned.outboxEvents).toBeGreaterThan(0);
		expect(await t.prisma.outboxEvent.count({ where: { aggregateId: a.deliveryId } })).toBe(0);
		expect(await history(a.deliveryId)).toEqual(before);
	});

	it('the migration backfill copies delivery status events the outbox still holds', async () => {
		const p = await m.product('rice');
		const a = await riderAssigned(t, m, p.id);
		const sql = readFileSync(
			new URL('../prisma/migrations/20261215110000_delivery_events/migration.sql', import.meta.url),
			'utf8',
		);
		const insert = sql.slice(sql.indexOf('INSERT INTO "delivery_events"'), sql.indexOf('ORDER BY'));
		expect(insert.length).toBeGreaterThan(100);
		await t.prisma.$executeRawUnsafe(insert);
		const copied = await t.prisma.deliveryEvent.findMany({
			where: { deliveryId: a.deliveryId, meta: { path: ['backfilledFrom'], equals: 'outbox' } },
			orderBy: { createdAt: 'asc' },
		});
		// One per status event (not delivery.offers), with the same steps the live rows have.
		const live = (await history(a.deliveryId)).filter((r) => r.meta === null);
		expect(copied.map((r) => r.toStatus)).toEqual(live.map((r) => r.toStatus));
		expect(copied.find((r) => r.toStatus === 'ASSIGNED')).toMatchObject({
			fromStatus: 'SEARCHING',
			actorType: 'RIDER',
			riderId: a.rider.id,
		});
	});

	it('only staff see the history, and only in their districts', async () => {
		const p = await m.product('rice');
		const a = await riderDelivered(t, m, p.id);
		const ops = await loginAdmin(t, 'ops-history@qareebgo.test', 'OPS');
		const detail = await request(t.http)
			.get(`/v1/admin/orders/${a.order.id}`)
			.set(ops.auth)
			.expect(200);
		const steps = detail.body.delivery.history as { to: string; riderName: string | null }[];
		expect(steps.map((s) => s.to)).toEqual([
			'SEARCHING',
			'ASSIGNED',
			'AT_PICKUP',
			'PICKED_UP',
			'AT_DROP',
			'DELIVERED',
		]);
		const riderName = (
			await t.prisma.riderProfile.findUniqueOrThrow({
				where: { id: a.rider.id },
				select: { user: { select: { fullName: true } } },
			})
		).user.fullName;
		expect(steps[1]?.riderName).toBe(riderName);

		const elsewhere = await createDistrict(t.prisma, 'history-elsewhere');
		const limited = await loginAdmin(t, 'ops-history-b@qareebgo.test', 'OPS', [elsewhere.id]);
		await request(t.http).get(`/v1/admin/orders/${a.order.id}`).set(limited.auth).expect(404);

		// Buyer, shop and rider views carry no history.
		const views = [
			(await request(t.http).get(`/v1/orders/${a.order.id}`).set(m.buyer.auth).expect(200)).body,
			(await request(t.http).get(`/v1/shop/orders/${a.order.id}`).set(m.owner.auth).expect(200))
				.body,
			(await request(t.http).get(`/v1/rider/jobs/${a.deliveryId}`).set(a.auth).expect(200)).body,
		];
		for (const v of views) expect(JSON.stringify(v)).not.toContain('"history"');
	});
});
