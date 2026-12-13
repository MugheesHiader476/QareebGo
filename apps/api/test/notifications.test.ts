/**
 * Notifications (task 3.5) and live updates (task 3.7).
 */
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { TimersService } from '../src/events/timers.service.js';
import { ConsolePushProvider } from '../src/notifications/push.provider.js';
import { rooms, RealtimeService } from '../src/realtime/realtime.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

describe('notifications and live updates', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let push: ConsolePushProvider;
	let url: string;

	beforeAll(async () => {
		t = await createTestApp();
		await t.app.listen(0, '127.0.0.1');
		url = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
		push = t.app.get(ConsolePushProvider);
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		push.sent.length = 0;
		m = await setupMarket(t);
		await request(t.http)
			.put('/v1/me/device')
			.set(m.owner.auth)
			.send({ fcmToken: 'shop-phone-token-1', appVersion: '0.1.0' })
			.expect(204);
		await request(t.http)
			.put('/v1/me/device')
			.set(m.buyer.auth)
			.send({ fcmToken: 'buyer-phone-token-1', appVersion: '0.1.0' })
			.expect(204);
	});

	/** What the worker does: hand every outbox event to the event bus (twice is harmless). */
	async function drainOutbox() {
		const bus = t.app.get(EventBus);
		const rows = await t.prisma.outboxEvent.findMany({ orderBy: { id: 'asc' } });
		for (const r of rows) {
			await bus.dispatch({
				eventId: r.id,
				aggregateType: r.aggregateType,
				aggregateId: r.aggregateId,
				eventType: r.eventType,
				payload: r.payload as Record<string, unknown>,
				occurredAt: r.createdAt.toISOString(),
			});
		}
	}

	async function placeOrder() {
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
			.set('Idempotency-Key', `key-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		return o.body as { id: string; orderNo: string };
	}

	describe('notifications (3.5)', () => {
		it('a new order rings the shop (push on the orders channel) and lands in both inboxes — once', async () => {
			const o = await placeOrder();
			await drainOutbox();
			await drainOutbox(); // a retried job must not notify twice
			expect(push.sent).toHaveLength(1);
			expect(push.sent[0]).toMatchObject({
				tokens: ['shop-phone-token-1'],
				message: { channel: 'orders' },
			});
			expect(push.sent[0]?.message.title).toBe(`نیا آرڈر! ${o.orderNo}`); // Urdu is the default
			const shopInbox = await request(t.http)
				.get('/v1/notifications')
				.set(m.owner.auth)
				.expect(200);
			expect(shopInbox.body).toMatchObject({ unread: 1, items: [{ type: 'orderPlacedShop' }] });
			const buyerInbox = await request(t.http)
				.get('/v1/notifications')
				.set(m.buyer.auth)
				.expect(200);
			expect(buyerInbox.body.items[0].type).toBe('orderPlacedBuyer');
		});

		it('no acknowledgement from the shop phone within 60 s → rings again + staff alert (no SMS)', async () => {
			const o = await placeOrder();
			await drainOutbox();
			const timers = t.app.get(TimersService);
			const realtime = t.app.get(RealtimeService);
			const alerts: unknown[] = [];
			const emit = realtime.emit.bind(realtime);
			realtime.emit = (to, event, payload) => {
				if (event === 'order.alert') alerts.push({ to, payload });
				return emit(to, event, payload);
			};
			try {
				const n = await t.prisma.notification.findFirstOrThrow({
					where: { type: 'orderPlacedShop' },
				});
				const job = {
					timer: 'notify.ack-check',
					entityId: n.id,
					version: 1,
					data: { userId: m.owner.userId, channel: 'orders', orderId: o.id },
				};
				push.sent.length = 0;
				await timers.fire(job);
				expect(push.sent).toHaveLength(1);
				expect(push.sent[0]?.message).toMatchObject({
					title: `نیا آرڈر! ${o.orderNo}`,
					channel: 'orders',
					data: { notificationId: n.id, repeat: '1' },
				});
				expect(alerts).toEqual([
					{ to: [rooms.adminOrders], payload: { orderId: o.id, reason: 'SHOP_NOT_ACKNOWLEDGED' } },
				]);

				push.sent.length = 0;
				alerts.length = 0;
				await request(t.http)
					.post('/v1/notifications/ack')
					.set(m.owner.auth)
					.send({ notificationId: n.id })
					.expect(204);
				await timers.fire(job);
				expect(push.sent).toEqual([]);
				expect(alerts).toEqual([]);
				// A timer queued before D-089 (it carried an SMS, no channel) still rings, never texts.
				await t.redis.client.del(`notif:ack:${n.id}`);
				await timers.fire({ ...job, data: { userId: m.owner.userId, orderId: o.id, sms: {} } });
				expect(push.sent.at(-1)?.message.channel).toBe('orders');
			} finally {
				realtime.emit = emit;
			}
		});

		it('buyer hears about each step by push in their language; the delivery code is in the push', async () => {
			await t.prisma.user.update({ where: { id: m.buyer.userId }, data: { preferredLang: 'en' } });
			const o = await placeOrder();
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 20 })
				.expect(200);
			await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/self-deliver`)
				.set(m.owner.auth)
				.expect(200);
			await drainOutbox();
			const buyerPushes = push.sent.filter((p) => p.tokens[0] === 'buyer-phone-token-1');
			expect(buyerPushes.map((p) => p.message.title)).toEqual([
				'Order accepted',
				'Order packed',
				'Order on the way',
			]);
			const code = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200))
				.body.deliveryCode;
			expect(buyerPushes.at(-1)?.message.body).toBe(
				`Your delivery code is ${code}. Give it only when you receive the parcel.`,
			);

			const second = await placeOrder();
			await request(t.http)
				.post(`/v1/shop/orders/${second.id}/reject`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OUT_OF_STOCK' })
				.expect(200);
			await drainOutbox();
			expect(push.sent.at(-1)?.message).toMatchObject({
				title: 'Order not accepted',
				body: `Order ${second.orderNo}: The shop could not accept: some items are out of stock. Try another shop.`,
				data: { type: 'orderRejectedBuyer' },
			});
		});

		it('the shop is told once when tracked stock runs low, and again when it sells out (D-105)', async () => {
			const soap = await m.product('cooking-oil', {
				name: 'Soap',
				stockMode: 'TRACKED',
				stockQty: 5,
			});
			const buy = async (quantity: number) => {
				const q = await request(t.http)
					.post('/v1/checkout/quote')
					.set(m.buyer.auth)
					.send({
						shopId: m.shop.id,
						items: [{ productId: soap.id, quantity }],
						addressId: m.addressId,
					})
					.expect(200);
				await request(t.http)
					.post('/v1/orders')
					.set(m.buyer.auth)
					.set('Idempotency-Key', `key-${q.body.quoteId}`)
					.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
					.expect(201);
				await drainOutbox();
			};
			const stockPushes = () =>
				push.sent
					.map((p) => p.message)
					.filter((msg) => ['lowStockShop', 'soldOutShop'].includes(String(msg.data?.type)));

			await buy(1); // 4 left: fine
			expect(stockPushes()).toHaveLength(0);
			await buy(1); // 3 left: running low
			expect(stockPushes()).toMatchObject([
				{
					body: 'Soap: صرف 3 باقی۔ ختم ہونے سے پہلے مزید منگوا لیں۔',
					data: { productId: soap.id },
				},
			]);
			await buy(1); // 2 left: already told
			expect(stockPushes()).toHaveLength(1);
			await buy(2); // sold out
			expect(stockPushes().map((msg) => msg.data?.type)).toEqual(['lowStockShop', 'soldOutShop']);
			expect(
				push.sent.filter(
					(p) =>
						p.tokens[0] === 'buyer-phone-token-1' &&
						['lowStockShop', 'soldOutShop'].includes(String(p.message.data?.type)),
				),
			).toHaveLength(0);
		});

		it('dead device tokens are removed when push says so', async () => {
			const original = push.send.bind(push);
			push.send = async (tokens, message) => {
				await original(tokens, message);
				return { invalid: tokens };
			};
			try {
				await placeOrder();
				await drainOutbox();
			} finally {
				push.send = original;
			}
			expect(
				(await t.prisma.device.findFirstOrThrow({ where: { userId: m.owner.userId } })).fcmToken,
			).toBeNull();
		});

		it('inbox: mark read one / all; someone else’s notification is 404', async () => {
			await placeOrder();
			await drainOutbox();
			const inbox = await request(t.http).get('/v1/notifications').set(m.owner.auth).expect(200);
			const id = inbox.body.items[0].id;
			await expectNotYours(t, 'post', `/v1/notifications/${id}/read`, m.buyer.accessToken);
			await expectNotYours(t, 'post', '/v1/notifications/ack', m.buyer.accessToken, {
				notificationId: id,
			});
			await request(t.http).post(`/v1/notifications/${id}/read`).set(m.owner.auth).expect(204);
			expect(
				(await request(t.http).get('/v1/notifications').set(m.owner.auth).expect(200)).body.unread,
			).toBe(0);
			await request(t.http).post('/v1/notifications/read-all').set(m.buyer.auth).expect(204);
			expect(
				(await request(t.http).get('/v1/notifications').set(m.buyer.auth).expect(200)).body.unread,
			).toBe(0);
		});

		it('shop verification results reach the owner by push', async () => {
			const outbox = await t.prisma.outboxEvent.create({
				data: {
					aggregateType: 'shop',
					aggregateId: m.shop.id,
					eventType: 'shop.verification.approved',
					payload: { shopId: m.shop.id, userId: m.owner.userId },
				},
			});
			await drainOutbox();
			expect(push.sent.at(-1)?.message.data.type).toBe('verificationApproved');
			expect(outbox.id).toBeTruthy();
		});
	});

	describe('live updates (3.7)', () => {
		const open = (token: string | undefined) =>
			new Promise<Socket>((resolve, reject) => {
				const socket = connect(`${url}/rt`, {
					auth: token ? { token } : {},
					transports: ['websocket'],
					reconnection: false,
				});
				socket.on('connect', () => resolve(socket));
				socket.on('connect_error', (error) => {
					socket.close();
					reject(error);
				});
			});
		const next = (socket: Socket, event: string, ms = 3000) =>
			new Promise<unknown>((resolve, reject) => {
				const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
				socket.once(event, (payload) => {
					clearTimeout(timer);
					resolve(payload);
				});
			});

		it('without a valid token the connection is refused', async () => {
			await expect(open(undefined)).rejects.toThrow(/UNAUTHORIZED/);
			await expect(open('not-a-token')).rejects.toThrow(/UNAUTHORIZED/);
		});

		it('a live connection is closed once its login is ended elsewhere (SEC-F10)', async () => {
			const realtime = t.app.get(RealtimeService);
			const previous = realtime.recheckMs;
			realtime.recheckMs = 100;
			const buyer = await open(m.buyer.accessToken);
			try {
				const closed = new Promise<string>((resolve) => buyer.once('disconnect', resolve));
				await request(t.http)
					.post('/v1/auth/logout-all')
					.set('Authorization', `Bearer ${m.buyer.accessToken}`)
					.expect((r) => expect(r.status).toBeLessThan(300));
				const reason = await Promise.race([
					closed,
					new Promise<string>((r) => setTimeout(() => r('still connected'), 3000)),
				]);
				expect(reason).toBe('io server disconnect');
			} finally {
				realtime.recheckMs = previous;
				buyer.close();
			}
		});

		it('order changes reach the buyer and the shop live; nobody hears other people’s rooms', async () => {
			const buyer = await open(m.buyer.accessToken);
			const shop = await open(m.owner.accessToken);
			const stranger = await open((await loginAs(t, '03001110003')).accessToken);
			try {
				const strangerHeard: unknown[] = [];
				stranger.on('order.updated', (p) => strangerHeard.push(p));
				const o = await placeOrder();
				const buyerGot = next(buyer, 'order.updated');
				const shopGotNew = next(shop, 'order.new');
				await drainOutbox();
				expect(await buyerGot).toMatchObject({ orderId: o.id, status: 'PLACED' });
				expect(await shopGotNew).toMatchObject({ orderId: o.id, orderNo: o.orderNo });
				// Direct emit to the shop room is not seen by the buyer.
				const buyerHeard: unknown[] = [];
				buyer.on('test.shop-only', (p) => buyerHeard.push(p));
				const shopGot = next(shop, 'test.shop-only');
				t.app.get(RealtimeService).emit([rooms.shop(m.shop.id)], 'test.shop-only', { ok: true });
				expect(await shopGot).toEqual({ ok: true });
				await new Promise((r) => setTimeout(r, 200));
				expect(buyerHeard).toEqual([]);
				expect(strangerHeard).toEqual([]);
			} finally {
				buyer.close();
				shop.close();
				stranger.close();
			}
		});
	});

	describe('test ring (battery-saver guide, D-096)', () => {
		it('rings only my own phones, on the channel my real alerts use; 3 per 10 minutes', async () => {
			const shopRing = await request(t.http)
				.post('/v1/notifications/test-ring')
				.set(m.owner.auth)
				.expect(200);
			expect(shopRing.body).toEqual({ devices: 1, channel: 'orders' });
			expect(push.sent).toHaveLength(1);
			expect(push.sent[0]?.tokens).toEqual(['shop-phone-token-1']);
			expect(push.sent[0]?.message.channel).toBe('orders');

			const buyerRing = await request(t.http)
				.post('/v1/notifications/test-ring')
				.set(m.buyer.auth)
				.expect(200);
			expect(buyerRing.body).toEqual({ devices: 1, channel: 'updates' });
			expect(push.sent[1]?.tokens).toEqual(['buyer-phone-token-1']);

			await request(t.http).post('/v1/notifications/test-ring').set(m.owner.auth).expect(200);
			await request(t.http).post('/v1/notifications/test-ring').set(m.owner.auth).expect(200);
			const limited = await request(t.http)
				.post('/v1/notifications/test-ring')
				.set(m.owner.auth)
				.expect(429);
			expect(limited.body.error.code).toBe('RATE_LIMITED');
			// No push ever went to someone else's phone.
			for (const sent of push.sent.filter((p) => p.message.channel === 'orders'))
				expect(sent.tokens).toEqual(['shop-phone-token-1']);
		});

		it('a phone with no push token is reported, and a logged-out call is refused', async () => {
			const fresh = await loginAs(t, '03001110009');
			const res = await request(t.http)
				.post('/v1/notifications/test-ring')
				.set(fresh.auth)
				.expect(200);
			expect(res.body.devices).toBe(0);
			await request(t.http).post('/v1/notifications/test-ring').expect(401);
		});
	});
});
