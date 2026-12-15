/** Whole order flows through the real API, for tests that need many orders (money invariants, E2E paths). */
import request from 'supertest';
import { EventBus } from '../../src/events/event-bus.js';
import type { TestApp } from './app.js';
import { loginAs } from './cross-tenant.js';
import { uploadPhoto } from './files.js';
import { BUYER_POINT, SHOP_POINT, type setupMarket } from './market.js';

type Market = Awaited<ReturnType<typeof setupMarket>>;
/** Near the shop, inside the first dispatch wave. */
export const NEAR_SHOP = { lat: 31.5255, lng: 74.35 };

/** Runs every unpublished outbox event through its handlers now (what the worker does). */
export async function drainOutbox(t: TestApp) {
	const bus = t.app.get(EventBus);
	const rows = await t.prisma.outboxEvent.findMany({
		where: { publishedAt: null },
		orderBy: { id: 'asc' },
	});
	for (const r of rows) {
		await bus.dispatch({
			eventId: r.id,
			aggregateType: r.aggregateType,
			aggregateId: r.aggregateId,
			eventType: r.eventType,
			payload: r.payload as Record<string, unknown>,
			occurredAt: r.createdAt.toISOString(),
		});
		await t.prisma.outboxEvent.update({ where: { id: r.id }, data: { publishedAt: new Date() } });
	}
}

let keyCounter = 0;

/** Buyer orders `qty` of a product; the shop has not answered yet. */
export async function placedOrder(t: TestApp, m: Market, productId: string, qty = 1) {
	const q = await request(t.http)
		.post('/v1/checkout/quote')
		.set(m.buyer.auth)
		.send({ shopId: m.shop.id, items: [{ productId, quantity: qty }], addressId: m.addressId })
		.expect(200);
	const o = await request(t.http)
		.post('/v1/orders')
		.set(m.buyer.auth)
		.set('Idempotency-Key', `flow-order-${String(++keyCounter).padStart(10, '0')}`)
		.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
		.expect(201);
	return o.body as { id: string; orderNo: string; totalPaisa: number };
}

/** Accepted and packed (READY_FOR_PICKUP). */
export async function packedOrder(t: TestApp, m: Market, productId: string, qty = 1) {
	const o = await placedOrder(t, m, productId, qty);
	await request(t.http)
		.post(`/v1/shop/orders/${o.id}/accept`)
		.set(m.owner.auth)
		.send({ prepMinutes: 10 })
		.expect(200);
	await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
	return o;
}

/** The shop delivers itself with the buyer's code. */
export async function selfDelivered(t: TestApp, m: Market, productId: string, qty = 1) {
	const o = await packedOrder(t, m, productId, qty);
	await request(t.http).post(`/v1/shop/orders/${o.id}/self-deliver`).set(m.owner.auth).expect(200);
	const code = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth)).body
		.deliveryCode;
	await request(t.http)
		.post(`/v1/shop/orders/${o.id}/delivered`)
		.set(m.owner.auth)
		.send({ code })
		.expect(200);
	return o;
}

/** An active, online rider next to the shop (created once per phone). */
export async function onlineRider(t: TestApp, m: Market, phone = '03002220001') {
	const r = await loginAs(t, phone, 'RIDER');
	const rider =
		(await t.prisma.riderProfile.findUnique({ where: { userId: r.userId } })) ??
		(await t.prisma.riderProfile.create({
			data: {
				userId: r.userId,
				districtId: m.district.id,
				vehicleClass: 'BIKE',
				vehicleNumber: 'LEB-1',
				status: 'ACTIVE',
			},
		}));
	await request(t.http)
		.post('/v1/rider/availability')
		.set(r.auth)
		.send({ online: true })
		.expect(204);
	await request(t.http)
		.post('/v1/rider/location')
		.set(r.auth)
		.send({ points: [{ ...NEAR_SHOP, at: new Date().toISOString() }] })
		.expect(200);
	return { rider, auth: r.auth };
}

/** The shop asks for a rider and the rider accepts (delivery ASSIGNED). */
export async function riderAssigned(
	t: TestApp,
	m: Market,
	productId: string,
	opts: { cash?: number; qty?: number; phone?: string } = {},
) {
	const r = await onlineRider(t, m, opts.phone);
	const o = await packedOrder(t, m, productId, opts.qty);
	await request(t.http)
		.post(`/v1/shop/orders/${o.id}/request-rider`)
		.set(m.owner.auth)
		.send({ sizeClass: 'M', cashToCollectPaisa: opts.cash ?? 0 })
		.expect(200);
	const d = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
	await request(t.http)
		.post(`/v1/deliveries/${d.id}/accept`)
		.set(r.auth)
		.set('Idempotency-Key', `flow-accept-${d.id}`)
		.expect(200);
	return { order: o, deliveryId: d.id, ...r };
}

/** The rider picks up with the shop's code (delivery PICKED_UP, order OUT_FOR_DELIVERY). */
export async function riderPickedUp(
	t: TestApp,
	m: Market,
	productId: string,
	opts: { cash?: number; qty?: number; phone?: string } = {},
) {
	const a = await riderAssigned(t, m, productId, opts);
	const pickupCode = (await request(t.http).get(`/v1/shop/orders/${a.order.id}`).set(m.owner.auth))
		.body.delivery.pickupCode;
	await request(t.http)
		.post(`/v1/deliveries/${a.deliveryId}/pickup`)
		.set(a.auth)
		.send({ code: pickupCode, photoFileId: await uploadPhoto(t, a.auth, 'PROOF'), ...SHOP_POINT })
		.expect(200);
	return a;
}

/** A QareebGo rider delivers; `cash` is what the shop asked the rider to collect. */
export async function riderDelivered(
	t: TestApp,
	m: Market,
	productId: string,
	opts: { cash?: number; qty?: number; phone?: string } = {},
) {
	const a = await riderPickedUp(t, m, productId, opts);
	const buyerCode = (await request(t.http).get(`/v1/orders/${a.order.id}`).set(m.buyer.auth)).body
		.deliveryCode;
	await request(t.http)
		.post(`/v1/deliveries/${a.deliveryId}/deliver`)
		.set(a.auth)
		.send({
			code: buyerCode,
			photoFileId: await uploadPhoto(t, a.auth, 'PROOF'),
			cashCollectedPaisa: opts.cash ?? 0,
			...BUYER_POINT,
		})
		.expect(200);
	return a;
}
