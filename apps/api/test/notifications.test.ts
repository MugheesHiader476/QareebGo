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
import { ConsoleSmsProvider } from '../src/notifications/sms.provider.js';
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
	let sms: ConsoleSmsProvider;
	let url: string;

	beforeAll(async () => {
		t = await createTestApp();
		await t.app.listen(0, '127.0.0.1');
		url = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
		push = t.app.get(ConsolePushProvider);
		sms = t.app.get(ConsoleSmsProvider);
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		push.sent.length = 0;
		sms.outbox.length = 0;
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

		it('no acknowledgement from the shop phone within 60 s → SMS; acknowledged → no SMS', async () => {
			const o = await placeOrder();
			await drainOutbox();
			const timers = t.app.get(TimersService);
			const n = await t.prisma.notification.findFirstOrThrow({
				where: { type: 'orderPlacedShop' },
			});
			const job = {
				timer: 'notify.ack-check',
				entityId: n.id,
				version: 1,
				data: {
					userId: m.owner.userId,
					sms: { key: 'newOrderFallback', values: { orderNo: o.orderNo } },
					orderId: o.id,
				},
			};
			await timers.fire(job);
			expect(sms.outbox.map((s) => s.text)).toEqual([
				`QareebGo: نیا آرڈر ${o.orderNo}۔ ایپ کھول کر قبول کریں۔`,
			]);

			sms.outbox.length = 0;
			await request(t.http)
				.post('/v1/notifications/ack')
				.set(m.owner.auth)
				.send({ notificationId: n.id })
				.expect(204);
			await timers.fire(job);
			expect(sms.outbox).toEqual([]);
		});

		it('buyer hears about each step; rejection also by SMS; the delivery code comes by SMS in their language', async () => {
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
			const buyerPushes = push.sent
				.filter((p) => p.tokens[0] === 'buyer-phone-token-1')
				.map((p) => p.message.title);
			expect(buyerPushes).toEqual(['Order accepted', 'Order packed', 'Order on the way']);
			const code = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200))
				.body.deliveryCode;
			expect(sms.outbox.at(-1)?.text).toBe(
				`QareebGo: delivery code ${code}. Share only when you get the parcel.`,
			);

			const second = await placeOrder();
			await request(t.http)
				.post(`/v1/shop/orders/${second.id}/reject`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OUT_OF_STOCK' })
				.expect(200);
			await drainOutbox();
			expect(sms.outbox.at(-1)?.text).toBe(
				`QareebGo: order ${second.orderNo} cancelled. Please try another shop.`,
			);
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

		it('shop verification results reach the owner by push and SMS', async () => {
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
			expect(sms.outbox.at(-1)?.to).toBe('+923001110001');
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
});
