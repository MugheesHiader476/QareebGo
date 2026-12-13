/**
 * Admin KPI dashboard (doc 18 §2.6, D-097): numbers checked against hand-made orders.
 */
import { pakistanDate } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { KpiService } from '../src/kpi/kpi.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

const DAY = 86_400_000;
const today = () => pakistanDate(new Date());
const yesterday = () => pakistanDate(new Date(Date.now() - DAY));
/** Noon in Pakistan on that day (safe from the midnight edges). */
const noonPk = (day: string) => new Date(`${day}T12:00:00+05:00`);

describe('admin KPI dashboard (D-097)', () => {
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

	async function order(
		day: string,
		o: {
			status: 'COMPLETED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';
			total?: bigint;
			confirmed?: boolean;
			delivered?: boolean;
			cancelledBy?: 'SHOP' | 'BUYER' | 'SYSTEM';
			reason?: string;
			riderAfterMinutes?: number | 'none';
			complaint?: boolean;
		},
	) {
		seq++;
		const placedAt = noonPk(day);
		const created = await t.prisma.order.create({
			data: {
				orderNo: `QG-K${String(seq).padStart(6, '0')}`,
				buyerUserId: m.buyer.userId,
				shopId: m.shop.id,
				districtId: m.district.id,
				status: o.status,
				addressSnapshot: { landmarkText: 'x' },
				deliveryLat: 31.53,
				deliveryLng: 74.35,
				fulfilment: 'PLATFORM_DELIVERY',
				itemsSubtotalPaisa: o.total ?? 10_000n,
				totalPaisa: o.total ?? 10_000n,
				paymentMethod: 'COD',
				idempotencyKey: `kpi-${seq}`,
				placedAt,
				confirmedAt: o.confirmed ? placedAt : null,
				deliveredAt: o.delivered ? placedAt : null,
				cancelledBy: o.cancelledBy ?? null,
				cancelReasonCode: o.reason ?? null,
			},
		});
		if (o.riderAfterMinutes !== undefined)
			await t.prisma.delivery.create({
				data: {
					orderId: created.id,
					requiredVehicle: 'BIKE',
					sizeClass: 'S',
					declaredValuePaisa: 10_000n,
					pickupLat: 31.52,
					pickupLng: 74.35,
					dropLat: 31.53,
					dropLng: 74.35,
					distanceM: 1100,
					riderFeePaisa: 10_000n,
					platformDeliveryCutPaisa: 1_000n,
					searchingSince: placedAt,
					assignedAt:
						o.riderAfterMinutes === 'none'
							? null
							: new Date(placedAt.getTime() + o.riderAfterMinutes * 60_000),
				},
			});
		if (o.complaint)
			await t.prisma.ticket.create({
				data: { orderId: created.id, openedByUserId: m.buyer.userId, category: 'MISSING_ITEM' },
			});
		return created;
	}

	async function makeDay() {
		const y = yesterday();
		await order(y, {
			status: 'COMPLETED',
			total: 10_000n,
			confirmed: true,
			delivered: true,
			riderAfterMinutes: 5,
			complaint: true,
		});
		await order(y, {
			status: 'COMPLETED',
			total: 20_000n,
			confirmed: true,
			delivered: true,
			riderAfterMinutes: 15,
		});
		await order(y, { status: 'REJECTED' });
		await order(y, { status: 'CANCELLED', cancelledBy: 'SYSTEM', reason: 'SHOP_TIMEOUT' });
		await order(y, { status: 'CANCELLED', cancelledBy: 'BUYER', reason: 'CHANGED_MIND' });
		await order(y, { status: 'CONFIRMED', confirmed: true, riderAfterMinutes: 'none' });
		await order(today(), { status: 'CONFIRMED', confirmed: true });
	}

	it('rolls up a day exactly; running it twice changes nothing', async () => {
		await makeDay();
		const kpi = t.app.get(KpiService);
		await kpi.rollupRecent();
		await kpi.rollupRecent();
		const report = await kpi.report({ days: 2, scope: [] });
		expect(report.days.map((d) => d.day)).toEqual([today(), yesterday()]);
		expect(report.days[1]).toMatchObject({
			ordersPlaced: 6,
			gmvDeliveredPaisa: 30_000,
			keptCount: 3,
			droppedCount: 2,
			missedCount: 1,
			deliveredCount: 2,
			cancelledCount: 3,
			disputedCount: 1,
			riderSearches: 3,
			riderAssigned: 2,
			riderWithin10: 1,
			activeShops: 1,
			acceptanceRateBps: 6_000,
			completionRateBps: 3_333,
			disputeRateBps: 5_000,
			riderWithin10Bps: 3_333,
			avgMinutesToRider: 10,
			medianMinutesToRider: 10,
		});
		expect(report.days[0]).toMatchObject({
			ordersPlaced: 1,
			keptCount: 1,
			acceptanceRateBps: 10_000,
		});
		expect(report.totals).toMatchObject({
			ordersPlaced: 7,
			keptCount: 4,
			droppedCount: 2,
			activeShops: 1,
		});
		expect(report.updatedAt).not.toBeNull();
		expect(await t.prisma.kpiDaily.count()).toBe(2);
	});

	it('an empty day is zeros with no rates', async () => {
		const report = await t.app.get(KpiService).report({ days: 3, scope: [] });
		expect(report.days).toHaveLength(3);
		expect(report.days[2]).toMatchObject({
			ordersPlaced: 0,
			acceptanceRateBps: null,
			avgMinutesToRider: null,
			medianMinutesToRider: null,
		});
		expect(report.updatedAt).toBeNull();
	});

	it('staff with orders.manage see the dashboard and the shops list; refresh is audited', async () => {
		await makeDay();
		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { autoAccept: true } });
		const support = await loginAdmin(t, 'support@test.local', 'SUPPORT');
		await request(t.http).get('/v1/admin/kpi').set(support.auth).expect(403);
		await request(t.http).get('/v1/admin/kpi/shops').set(support.auth).expect(403);
		await request(t.http).post('/v1/admin/kpi/refresh').set(support.auth).expect(403);
		await request(t.http)
			.get('/v1/admin/kpi')
			.set(m.owner.auth)
			.expect((r) => expect([401, 403]).toContain(r.status));

		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		const refreshed = await request(t.http).post('/v1/admin/kpi/refresh').set(ops.auth).expect(200);
		expect(refreshed.body).toEqual({ daysRebuilt: 31 });
		expect(await t.prisma.auditLog.count({ where: { action: 'kpi.refresh' } })).toBe(1);

		const report = await request(t.http).get('/v1/admin/kpi?days=7').set(ops.auth).expect(200);
		expect(report.body.days).toHaveLength(7);
		expect(report.body.totals.ordersPlaced).toBe(7);
		await request(t.http).get('/v1/admin/kpi?days=40').set(ops.auth).expect(400);

		const shops = await request(t.http).get('/v1/admin/kpi/shops?days=7').set(ops.auth).expect(200);
		expect(shops.body.items).toHaveLength(1);
		expect(shops.body.items[0]).toMatchObject({
			shopId: m.shop.id,
			autoAccept: true,
			ordersPlaced: 7,
			keptCount: 4,
			droppedCount: 2,
			missedCount: 1,
			acceptanceRateBps: 6_666,
			deliveredEver: 2,
			holiday: null,
		});
	});

	it('staff limited to another district see none of these numbers and cannot ask for this one', async () => {
		await makeDay();
		await t.app.get(KpiService).rollupRecent();
		const other = await createDistrict(t.prisma, 'other-district');
		const ops = await loginAdmin(t, 'ops-other@test.local', 'OPS', [other.id]);
		const report = await request(t.http).get('/v1/admin/kpi').set(ops.auth).expect(200);
		expect(report.body.totals.ordersPlaced).toBe(0);
		const shops = await request(t.http).get('/v1/admin/kpi/shops').set(ops.auth).expect(200);
		expect(shops.body.items).toEqual([]);
		await request(t.http)
			.get(`/v1/admin/kpi?districtId=${m.district.id}`)
			.set(ops.auth)
			.expect(404);
		await request(t.http)
			.get(`/v1/admin/kpi/shops?districtId=${m.district.id}`)
			.set(ops.auth)
			.expect(404);
		// Staff of this district see it.
		const local = await loginAdmin(t, 'ops-local@test.local', 'OPS', [m.district.id]);
		const mine = await request(t.http).get('/v1/admin/kpi').set(local.auth).expect(200);
		expect(mine.body.totals.ordersPlaced).toBe(7);
	});

	it('a complaint days after the order still reaches the day it was placed', async () => {
		const placed = pakistanDate(new Date(Date.now() - 5 * DAY));
		const o = await order(placed, { status: 'COMPLETED', confirmed: true, delivered: true });
		const kpi = t.app.get(KpiService);
		await kpi.rollupRecent();
		await t.prisma.ticket.create({
			data: { orderId: o.id, openedByUserId: m.buyer.userId, category: 'MISSING_ITEM' },
		});
		await kpi.rollupRecent();
		const day = (await kpi.report({ days: 7, scope: [] })).days.find((d) => d.day === placed);
		expect(day).toMatchObject({ ordersPlaced: 1, deliveredCount: 1, disputedCount: 1 });
	});

	it('two rebuilds at the same time both succeed', async () => {
		await makeDay();
		const kpi = t.app.get(KpiService);
		await Promise.all([kpi.rollupRecent(), kpi.rollupRecent(), kpi.rollupRecent()]);
		expect(await t.prisma.kpiDaily.count()).toBe(2);
	});
});
