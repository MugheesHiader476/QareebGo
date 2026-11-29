/**
 * Buyer ↔ shop chat on an order (D-084): only the two sides, open while the order runs and for
 * 3 days after it ends, unread counts, photo rules, one outbox event per message.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createShop } from './helpers/catalog.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { uploadPhoto } from './helpers/files.js';
import { setupMarket } from './helpers/market.js';

describe('order chat', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let orderId: string;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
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
			.set('Idempotency-Key', `chat-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		orderId = o.body.id;
	});

	const buyerSend = (message: string, extra: object = {}) =>
		request(t.http)
			.post(`/v1/orders/${orderId}/messages`)
			.set(m.buyer.auth)
			.send({ message, ...extra });
	const shopSend = (message: string) =>
		request(t.http).post(`/v1/shop/orders/${orderId}/messages`).set(m.owner.auth).send({ message });

	it('buyer and shop talk; each sees their own bubbles, names and unread counts', async () => {
		const sent = await buyerSend('Can I pay by Easypaisa?').expect(200);
		expect(sent.body).toMatchObject({ canSend: true, withName: expect.any(String) });
		expect(sent.body.items).toEqual([
			expect.objectContaining({
				from: 'BUYER',
				mine: true,
				message: 'Can I pay by Easypaisa?',
				photoUrl: null,
			}),
		]);
		// The shop has 1 unread on the order until it opens the chat.
		const before = await request(t.http)
			.get(`/v1/shop/orders/${orderId}`)
			.set(m.owner.auth)
			.expect(200);
		expect(before.body.chatUnread).toBe(1);
		const shopChat = await request(t.http)
			.get(`/v1/shop/orders/${orderId}/messages`)
			.set(m.owner.auth)
			.expect(200);
		expect(shopChat.body.items[0]).toMatchObject({ from: 'BUYER', mine: false });
		const after = await request(t.http)
			.get(`/v1/shop/orders/${orderId}`)
			.set(m.owner.auth)
			.expect(200);
		expect(after.body.chatUnread).toBe(0);

		await shopSend('Yes, send to 0300-1234567 and share the screenshot').expect(200);
		const buyerOrder = await request(t.http)
			.get(`/v1/orders/${orderId}`)
			.set(m.buyer.auth)
			.expect(200);
		expect(buyerOrder.body.chatUnread).toBe(1);
		const chat = await request(t.http)
			.get(`/v1/orders/${orderId}/messages`)
			.set(m.buyer.auth)
			.expect(200);
		expect(chat.body.items.map((x: { from: string; mine: boolean }) => [x.from, x.mine])).toEqual([
			['BUYER', true],
			['SHOP', false],
		]);
		// Each message is one event for the worker (live update + push).
		expect(
			await t.prisma.outboxEvent.count({
				where: { aggregateId: orderId, eventType: 'order.message' },
			}),
		).toBe(2);
	});

	it('a payment screenshot can be sent; only a CHAT photo of your own', async () => {
		const photo = await uploadPhoto(t, m.buyer.auth, 'CHAT');
		const ok = await buyerSend('', { photoFileId: photo }).expect(200);
		expect(ok.body.items[0].message).toBe('');
		const other = await uploadPhoto(t, m.owner.auth, 'CHAT');
		await buyerSend('x', { photoFileId: other }).expect(404);
		const ticketPhoto = await uploadPhoto(t, m.buyer.auth, 'TICKET');
		const wrong = await buyerSend('x', { photoFileId: ticketPhoto }).expect(422);
		expect(wrong.body.error.code).toBe('FILE_WRONG_PURPOSE');
		await buyerSend('').expect(400); // nothing to send
	});

	it('nobody else can read or write (404)', async () => {
		const intruder = await loginAs(t, '03001110003');
		await expectNotYours(t, 'get', `/v1/orders/${orderId}/messages`, intruder.accessToken);
		await expectNotYours(t, 'post', `/v1/orders/${orderId}/messages`, intruder.accessToken, {
			message: 'hi',
		});
		const otherOwner = await loginAs(t, '03001110004', 'SHOP_OWNER');
		await createShop(t.prisma, otherOwner.userId, m.district.id);
		await expectNotYours(t, 'get', `/v1/shop/orders/${orderId}/messages`, otherOwner.accessToken);
		await expectNotYours(t, 'post', `/v1/shop/orders/${orderId}/messages`, otherOwner.accessToken, {
			message: 'hi',
		});
	});

	it('read-only 3 days after the order ended', async () => {
		await t.prisma.order.update({
			where: { id: orderId },
			data: { status: 'COMPLETED', completedAt: new Date(Date.now() - 4 * 86_400_000) },
		});
		const view = await request(t.http)
			.get(`/v1/orders/${orderId}/messages`)
			.set(m.buyer.auth)
			.expect(200);
		expect(view.body.canSend).toBe(false);
		const closed = await buyerSend('Hello?').expect(409);
		expect(closed.body.error.code).toBe('CHAT_CLOSED');
		await t.prisma.order.update({ where: { id: orderId }, data: { completedAt: new Date() } });
		await buyerSend('Thanks!').expect(200);
	});
});
