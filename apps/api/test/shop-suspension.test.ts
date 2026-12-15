/**
 * Suspending an account stops what it runs (audit finding API-001, D-111, D-113):
 *  - a banned / suspended shop owner's shop leaves the buyer app at once and takes no orders;
 *  - restoring the account brings back only what the account suspension stopped — a shop or rider that
 *    staff stopped themselves stays stopped until staff restore it;
 *  - a banned rider goes offline and any job not yet picked up goes back to dispatch;
 *  - a suspended / banned owner cannot log in, so their shop's orders not handed over yet are cancelled
 *    as SHOP_UNAVAILABLE (state machine, order_events + outbox, stock back, buyer told why) and orders
 *    already out get a staff alert; a rider stopped while holding a parcel gets a staff alert too —
 *    both show on the orders board as "needs action";
 *  - a ban blocks the CNIC on the account's KYC too, not only the phone number (API-004);
 *  - staff can pause / restore a shop (district-scoped, audited) and see a Shops list and detail.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { OnboardingService } from '../src/shops/onboarding.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createShop } from './helpers/catalog.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import {
	drainOutbox,
	packedOrder,
	placedOrder,
	riderAssigned,
	riderPickedUp,
} from './helpers/flows.js';
import { ORDER_END_TEXTS } from '@qareebgo/shared';
import { DispatchService } from '../src/delivery/dispatch.service.js';
import { setupMarket } from './helpers/market.js';

describe('suspension knock-on and staff shop pause (API-001, D-113)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let ops: Awaited<ReturnType<typeof loginAdmin>>;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
		ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
	});

	const at = `lat=${31.53}&lng=${74.35}`;
	const listed = async () =>
		((await request(t.http).get(`/v1/shops?${at}`).expect(200)).body.items as { id: string }[]).map(
			(s) => s.id,
		);
	const quote = (productId: string) =>
		request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({ shopId: m.shop.id, items: [{ productId, quantity: 1 }], addressId: m.addressId });
	const setUser = (userId: string, status: 'ACTIVE' | 'SUSPENDED' | 'BANNED') =>
		request(t.http)
			.post(`/v1/admin/users/${userId}/status`)
			.set(ops.auth)
			.send({ status, reason: `test ${status.toLowerCase()}` });
	const setShop = (status: 'ACTIVE' | 'SUSPENDED', auth = ops.auth, id = m.shop.id) =>
		request(t.http)
			.post(`/v1/admin/shops/${id}/status`)
			.set(auth)
			.send({ status, reason: `staff ${status.toLowerCase()} test` });
	const inboxTypes = async (userId: string) =>
		(await t.prisma.notification.findMany({ where: { userId } })).map((n) => n.type);
	const shopRow = () => t.prisma.shop.findUniqueOrThrow({ where: { id: m.shop.id } });

	it('banning the owner hides the shop at once and refuses orders', async () => {
		const p = await m.product('rice');
		expect(await listed()).toEqual([m.shop.id]);
		await setUser(m.owner.userId, 'BANNED').expect(200);

		expect(await shopRow()).toMatchObject({
			status: 'SUSPENDED',
			suspensionSource: 'ACCOUNT',
			suspensionReason: 'test banned',
		});
		expect(await listed()).toEqual([]);
		const q = await quote(p.id).expect(200);
		expect(q.body.problems).toContain('SHOP_UNAVAILABLE');
		expect(q.body.canOrder).toBe(false);
		expect(await t.prisma.order.count()).toBe(0);
	});

	it('an owner suspended by a direct DB change still cannot be ordered from (pricing checks the owner)', async () => {
		const p = await m.product('rice');
		await t.prisma.user.update({ where: { id: m.owner.userId }, data: { status: 'SUSPENDED' } });
		expect((await quote(p.id).expect(200)).body.problems).toContain('SHOP_UNAVAILABLE');
	});

	it('restoring the owner brings back a shop stopped with the account, not one staff paused', async () => {
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		expect(await shopRow()).toMatchObject({
			status: 'ACTIVE',
			suspensionSource: null,
			suspendedAt: null,
			suspensionReason: null,
		});
		expect(await listed()).toEqual([m.shop.id]);

		// Staff paused it first: the account suspension and restore leave the staff pause in place.
		await setShop('SUSPENDED').expect(200);
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		expect(await shopRow()).toMatchObject({ status: 'SUSPENDED', suspensionSource: 'STAFF' });
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		expect(await shopRow()).toMatchObject({ status: 'SUSPENDED', suspensionSource: 'STAFF' });
		expect(await listed()).toEqual([]);
	});

	it('staff pausing a shop stopped with the account makes it a staff pause', async () => {
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		await setShop('SUSPENDED').expect(200);
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		expect(await shopRow()).toMatchObject({ status: 'SUSPENDED', suspensionSource: 'STAFF' });
	});

	it('a staff-paused shop is restored only by staff, and not while the owner is stopped', async () => {
		await setShop('SUSPENDED').expect(200);
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		expect((await setShop('ACTIVE').expect(409)).body.error.code).toBe('ACCOUNT_NOT_ACTIVE');
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		const back = await setShop('ACTIVE').expect(200);
		expect(back.body).toMatchObject({ status: 'ACTIVE', suspensionSource: null });
		expect(await listed()).toEqual([m.shop.id]);
		expect((await setShop('ACTIVE').expect(409)).body.error.code).toBe('SHOP_NOT_PAUSED');
	});

	it('a staff pause tells the owner, blocks new orders and accepting, but running orders can finish', async () => {
		const p = await m.product('rice', { stockMode: 'TRACKED', stockQty: 5 });
		const running = await placedOrder(t, m, p.id);
		const paused = await setShop('SUSPENDED').expect(200);
		expect(paused.body).toMatchObject({
			status: 'SUSPENDED',
			suspensionSource: 'STAFF',
			suspensionReason: 'staff suspended test',
		});
		expect((await setShop('SUSPENDED').expect(409)).body.error.code).toBe('SHOP_ALREADY_PAUSED');

		await drainOutbox(t);
		expect(await inboxTypes(m.owner.userId)).toContain('shopSuspended');

		expect((await quote(p.id).expect(200)).body.problems).toContain('SHOP_UNAVAILABLE');
		const accept = await request(t.http)
			.post(`/v1/shop/orders/${running.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 10 })
			.expect(403);
		expect(accept.body.error.code).toBe('SHOP_NOT_ACTIVE');
		await request(t.http)
			.post(`/v1/shop/orders/${running.id}/reject`)
			.set(m.owner.auth)
			.send({ reasonCode: 'OUT_OF_STOCK' })
			.expect(200);
		expect((await t.prisma.order.findUniqueOrThrow({ where: { id: running.id } })).status).toBe(
			'REJECTED',
		);

		await setShop('ACTIVE').expect(200);
		await drainOutbox(t);
		expect(await inboxTypes(m.owner.userId)).toContain('shopRestored');
	});

	it('banning a rider takes them offline and hands back a job not yet picked up', async () => {
		const p = await m.product('rice');
		const a = await riderAssigned(t, m, p.id);
		const riderUser = (await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.rider.id } }))
			.userId;
		await setUser(riderUser, 'BANNED').expect(200);
		expect(
			await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.rider.id } }),
		).toMatchObject({ status: 'BANNED', suspensionSource: 'ACCOUNT', availability: 'OFFLINE' });

		await drainOutbox(t);
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { id: a.deliveryId } });
		// Back to dispatch (and, with no other rider near, on to "no rider found" for the shop).
		expect(d.riderId).toBeNull();
		expect(['SEARCHING', 'NO_RIDER_FOUND']).toContain(d.status);
		const released = await t.prisma.outboxEvent.findMany({
			where: { aggregateId: a.deliveryId, eventType: 'delivery.searching' },
		});
		expect(released.map((e) => (e.payload as { reason?: string }).reason)).toContain(
			'RIDER_SUSPENDED',
		);
		// The ban told the account nothing extra (it is logged out); no "dropped jobs" text.
		expect(await inboxTypes(riderUser)).not.toContain('riderSuspended');
	});

	it('a parcel already picked up stays with the stopped rider for staff to handle', async () => {
		const p = await m.product('rice');
		const a = await riderPickedUp(t, m, p.id);
		const riderUser = (await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.rider.id } }))
			.userId;
		await setUser(riderUser, 'SUSPENDED').expect(200);
		await drainOutbox(t);
		expect(
			(await t.prisma.delivery.findUniqueOrThrow({ where: { id: a.deliveryId } })).status,
		).toBe('PICKED_UP');
	});

	it('restoring a rider account brings back only a rider stopped with the account (offline)', async () => {
		const r = await loginAs(t, '03002220009', 'RIDER');
		const rider = await t.prisma.riderProfile.create({
			data: { userId: r.userId, districtId: m.district.id, vehicleClass: 'BIKE', status: 'ACTIVE' },
		});
		await setUser(r.userId, 'SUSPENDED').expect(200);
		await setUser(r.userId, 'BANNED').expect(200);
		expect(
			await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }),
		).toMatchObject({ status: 'BANNED', suspensionSource: 'ACCOUNT' });
		await setUser(r.userId, 'ACTIVE').expect(200);
		expect(
			await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }),
		).toMatchObject({ status: 'ACTIVE', suspensionSource: null, availability: 'OFFLINE' });

		// Staff suspended the rider: the account restore leaves it suspended.
		await request(t.http)
			.patch(`/v1/admin/riders/${rider.id}`)
			.set(ops.auth)
			.send({ status: 'SUSPENDED', reason: 'staff decided' })
			.expect(200);
		await setUser(r.userId, 'SUSPENDED').expect(200);
		await setUser(r.userId, 'ACTIVE').expect(200);
		expect(
			await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }),
		).toMatchObject({ status: 'SUSPENDED', suspensionSource: 'STAFF' });
		// And the staff rider page cannot restore a rider whose account is stopped.
		await setUser(r.userId, 'SUSPENDED').expect(200);
		const refused = await request(t.http)
			.patch(`/v1/admin/riders/${rider.id}`)
			.set(ops.auth)
			.send({ status: 'ACTIVE', reason: 'staff restore' })
			.expect(409);
		expect(refused.body.error.code).toBe('ACCOUNT_NOT_ACTIVE');
	});

	const order = (id: string) => t.prisma.order.findUniqueOrThrow({ where: { id } });
	const accept = (id: string) =>
		request(t.http)
			.post(`/v1/shop/orders/${id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 10 })
			.expect(200);
	const board = async () => ({
		counts: (await request(t.http).get('/v1/admin/orders/counts').set(ops.auth).expect(200)).body,
		stuck: (await request(t.http).get('/v1/admin/orders?stuck=true').set(ops.auth).expect(200)).body
			.items as { id: string; needsAction: string[] }[],
	});

	it('banning the owner cancels orders not handed over yet and alerts staff about one already out', async () => {
		const p = await m.product('rice', { stockMode: 'TRACKED', stockQty: 20 });
		const placed = await placedOrder(t, m, p.id);
		const accepted = await placedOrder(t, m, p.id);
		await accept(accepted.id);
		const withRider = await riderAssigned(t, m, p.id);
		const out = await packedOrder(t, m, p.id);
		await request(t.http)
			.post(`/v1/shop/orders/${out.id}/self-deliver`)
			.set(m.owner.auth)
			.expect(200);
		expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(16);
		await drainOutbox(t);
		const inboxBefore = await t.prisma.notification.count({ where: { userId: m.owner.userId } });

		await setUser(m.owner.userId, 'BANNED').expect(200);

		// Cancelled at once, in the ban's transaction, through the state machine.
		const ended = [placed.id, accepted.id, withRider.order.id];
		for (const id of ended)
			expect(await order(id)).toMatchObject({
				status: 'CANCELLED',
				cancelReasonCode: 'SHOP_UNAVAILABLE',
				cancelledBy: 'ADMIN',
			});
		const events = await t.prisma.orderEvent.findMany({
			where: { orderId: { in: ended }, toStatus: 'CANCELLED' },
		});
		expect(events).toHaveLength(3);
		for (const e of events)
			expect(e).toMatchObject({
				actorType: 'ADMIN',
				actorId: ops.adminId,
				reason: 'SHOP_UNAVAILABLE',
			});
		const outbox = await t.prisma.outboxEvent.findMany({
			where: { aggregateId: { in: ended }, eventType: 'order.cancelled' },
		});
		expect(outbox.map((o) => (o.payload as { reason: string }).reason)).toEqual([
			'SHOP_UNAVAILABLE',
			'SHOP_UNAVAILABLE',
			'SHOP_UNAVAILABLE',
		]);
		// Reserved stock is back.
		expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty).toBe(19);
		// Already out with the shop's own delivery: not cancelled, staff alert instead.
		expect((await order(out.id)).status).toBe('OUT_FOR_DELIVERY');
		expect(
			await t.prisma.staffAlert.findMany({
				select: { kind: true, orderId: true, resolvedAt: true },
			}),
		).toEqual([{ kind: 'SHOP_OWNER_STOPPED', orderId: out.id, resolvedAt: null }]);

		await drainOutbox(t);
		// The rider job of the cancelled order ends too.
		expect(
			(await t.prisma.delivery.findUniqueOrThrow({ where: { id: withRider.deliveryId } })).status,
		).toBe('CANCELLED');
		// The buyer is told why, in their language (Urdu by default); the logged-out owner gets nothing.
		const told = await t.prisma.notification.findMany({
			where: { userId: m.buyer.userId, type: 'orderCancelledBuyer' },
		});
		expect(told).toHaveLength(3);
		for (const n of told) expect(n.body).toContain(ORDER_END_TEXTS.SHOP_UNAVAILABLE.ur);
		expect(await t.prisma.notification.count({ where: { userId: m.owner.userId } })).toBe(
			inboxBefore,
		);
		// The buyer's order screen gives the same reason.
		const view = await request(t.http).get(`/v1/orders/${placed.id}`).set(m.buyer.auth).expect(200);
		expect(view.body.cancelReasonCode).toBe('SHOP_UNAVAILABLE');

		// The orders board shows the order that is out as needing action.
		const b = await board();
		expect(b.counts.NEEDS_ACTION).toBe(1);
		expect(b.stuck.find((i) => i.id === out.id)?.needsAction).toEqual(['SHOP_OWNER_STOPPED']);
		const detail = await request(t.http)
			.get(`/v1/admin/orders/${out.id}`)
			.set(ops.auth)
			.expect(200);
		expect(detail.body.alerts).toEqual([{ kind: 'SHOP_OWNER_STOPPED', at: expect.any(String) }]);
	});

	it('suspending the owner (they cannot log in either) cancels the same way; restoring does not undo it', async () => {
		const p = await m.product('rice');
		const placed = await placedOrder(t, m, p.id);
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		expect(await order(placed.id)).toMatchObject({
			status: 'CANCELLED',
			cancelReasonCode: 'SHOP_UNAVAILABLE',
		});
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		expect((await order(placed.id)).status).toBe('CANCELLED');
		// The owner really is locked out while suspended (why the orders could not wait).
		await setUser(m.owner.userId, 'SUSPENDED').expect(200);
		const login = await request(t.http)
			.post('/v1/auth/login')
			.send({ phone: '03001110001', password: 'test-pass-word-2026' });
		expect(login.body.error?.code).toBe('ACCOUNT_BLOCKED');
	});

	it('a staff pause alone (owner still active) cancels nothing', async () => {
		const p = await m.product('rice');
		const placed = await placedOrder(t, m, p.id);
		await setShop('SUSPENDED').expect(200);
		expect((await order(placed.id)).status).toBe('PLACED');
		expect(await t.prisma.staffAlert.count()).toBe(0);
	});

	it('a rider stopped while holding a parcel puts the order on the board as needing action', async () => {
		const p = await m.product('rice');
		const a = await riderPickedUp(t, m, p.id);
		expect((await board()).counts.NEEDS_ACTION).toBe(0);
		const riderUser = (await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.rider.id } }))
			.userId;
		await setUser(riderUser, 'SUSPENDED').expect(200);
		await drainOutbox(t);
		// Handling the event twice (worker retry) keeps one alert.
		await t.app.get(DispatchService).releaseStoppedRider(a.rider.id);
		expect(await t.prisma.staffAlert.findMany({ select: { kind: true, orderId: true } })).toEqual([
			{ kind: 'RIDER_STOPPED_WITH_PARCEL', orderId: a.order.id },
		]);
		const b = await board();
		expect(b.counts.NEEDS_ACTION).toBe(1);
		expect(b.stuck.find((i) => i.id === a.order.id)?.needsAction).toEqual([
			'RIDER_STOPPED_WITH_PARCEL',
		]);
		const detail = await request(t.http)
			.get(`/v1/admin/orders/${a.order.id}`)
			.set(ops.auth)
			.expect(200);
		expect(detail.body.alerts.map((x: { kind: string }) => x.kind)).toEqual([
			'RIDER_STOPPED_WITH_PARCEL',
		]);
		// District-limited staff elsewhere do not see it.
		const other = await createDistrict(t.prisma, 'alerts-elsewhere');
		const limited = await loginAdmin(t, 'ops-c@qareebgo.test', 'OPS', [other.id]);
		const counts = (
			await request(t.http).get('/v1/admin/orders/counts').set(limited.auth).expect(200)
		).body;
		expect(counts.NEEDS_ACTION).toBe(0);
	});

	it('a paused shop’s owner still cannot touch another shop’s orders (404)', async () => {
		const otherOwner = await loginAs(t, '03001110007', 'SHOP_OWNER');
		const otherShop = await createShop(t.prisma, otherOwner.userId, m.district.id);
		await t.prisma.shop.update({ where: { id: otherShop.id }, data: { isOpen: true } });
		const theirs = await m.product('rice', { shopId: otherShop.id });
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: otherShop.id,
				items: [{ productId: theirs.id, quantity: 1 }],
				addressId: m.addressId,
			})
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', 'paused-cross-tenant-0001')
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		await setShop('SUSPENDED').expect(200);
		for (const [method, path, body] of [
			['get', `/v1/shop/orders/${o.body.id}`, undefined],
			['post', `/v1/shop/orders/${o.body.id}/reject`, { reasonCode: 'OUT_OF_STOCK' }],
			['post', `/v1/shop/orders/${o.body.id}/cancel`, { reasonCode: 'OUT_OF_STOCK' }],
			[
				'post',
				`/v1/shop/orders/${o.body.id}/request-rider`,
				{ sizeClass: 'M', cashToCollectPaisa: 0 },
			],
		] as const)
			await expectNotYours(t, method, path, m.owner.accessToken, body);
		expect((await order(o.body.id)).status).toBe('PLACED');
	});

	it('a ban blocks the CNIC on the account’s KYC as well as the phone (API-004)', async () => {
		const hmac = t.app.get(OnboardingService).cnicHmac('3520212345671');
		await t.prisma.verificationRequest.create({
			data: {
				subjectType: 'SHOP',
				subjectId: m.shop.id,
				userId: m.owner.userId,
				status: 'APPROVED',
				cnicHmac: hmac,
			},
		});
		await setUser(m.owner.userId, 'BANNED').expect(200);
		// Banning again (after a restore) does not add duplicate rows.
		await setUser(m.owner.userId, 'ACTIVE').expect(200);
		await setUser(m.owner.userId, 'BANNED').expect(200);
		const rows = await t.prisma.bannedIdentity.findMany();
		expect(rows.filter((r) => r.phoneE164 === '+923001110001')).toHaveLength(1);
		const cnicRows = rows.filter((r) => r.cnicHmac);
		expect(cnicRows).toHaveLength(1);
		expect(Buffer.from(cnicRows[0]?.cnicHmac as Uint8Array).equals(Buffer.from(hmac))).toBe(true);
	});

	it('staff Shops list: search by name or owner phone, detail with reviews; permission and audit', async () => {
		const list = await request(t.http).get('/v1/admin/shops').set(ops.auth).expect(200);
		expect(list.body.items).toHaveLength(1);
		expect(list.body.items[0]).toMatchObject({
			id: m.shop.id,
			status: 'ACTIVE',
			ownerPhoneMasked: '*********0001',
		});
		expect(JSON.stringify(list.body)).not.toContain('3001110001');
		const byPhone = await request(t.http)
			.get('/v1/admin/shops?q=0300-1110001')
			.set(ops.auth)
			.expect(200);
		expect(byPhone.body.items.map((s: { id: string }) => s.id)).toEqual([m.shop.id]);
		const byName = await request(t.http).get('/v1/admin/shops?q=kiryana').set(ops.auth).expect(200);
		expect(byName.body.items).toHaveLength(1);
		const none = await request(t.http).get('/v1/admin/shops?q=nothing').set(ops.auth).expect(200);
		expect(none.body.items).toEqual([]);
		const paused = await request(t.http)
			.get('/v1/admin/shops?status=SUSPENDED')
			.set(ops.auth)
			.expect(200);
		expect(paused.body.items).toEqual([]);

		const detail = await request(t.http)
			.get(`/v1/admin/shops/${m.shop.id}`)
			.set(ops.auth)
			.expect(200);
		expect(detail.body).toMatchObject({
			ownerUserId: m.owner.userId,
			ownerStatus: 'ACTIVE',
			unpaidBills: { count: 0, amountPaisa: 0 },
			reviews: [],
		});

		// Support may look, not pause; an app token is never a staff token.
		const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
		await request(t.http).get('/v1/admin/shops').set(support.auth).expect(200);
		await setShop('SUSPENDED', support.auth).expect(403);
		await request(t.http).get('/v1/admin/shops').set(m.owner.auth).expect(401);

		await setShop('SUSPENDED').expect(200);
		const audit = await t.prisma.auditLog.findMany({ where: { action: 'shop.status' } });
		expect(audit).toHaveLength(1);
		expect(audit[0]).toMatchObject({ entityType: 'shop', entityId: m.shop.id });
	});

	it('district-limited staff cannot see or pause a shop outside their districts (404)', async () => {
		const other = await createDistrict(t.prisma, 'other-district');
		const limited = await loginAdmin(t, 'ops-b@qareebgo.test', 'OPS', [other.id]);
		expect(
			(await request(t.http).get('/v1/admin/shops').set(limited.auth).expect(200)).body.items,
		).toEqual([]);
		await request(t.http).get(`/v1/admin/shops/${m.shop.id}`).set(limited.auth).expect(404);
		await setShop('SUSPENDED', limited.auth).expect(404);
		await request(t.http)
			.get(`/v1/admin/shops?districtId=${m.district.id}`)
			.set(limited.auth)
			.expect(404);
		expect((await shopRow()).status).toBe('ACTIVE');
	});
});
