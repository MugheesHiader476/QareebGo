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
import { loginAdmin } from './helpers/admin.js';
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

	it('report the other side (D-085): staff see the chat (audited) and can lock it', async () => {
		const sent = await shopSend('Pay me double or no delivery').expect(200);
		const msgId = sent.body.items[0].id;
		// The shop cannot report its own message; the buyer can (a repeat is harmless).
		const own = await request(t.http)
			.post(`/v1/shop/orders/${orderId}/messages/${msgId}/report`)
			.set(m.owner.auth)
			.send({ reason: 'SCAM' })
			.expect(422);
		expect(own.body.error.code).toBe('CANNOT_REPORT_OWN');
		for (let i = 0; i < 2; i += 1) {
			const r = await request(t.http)
				.post(`/v1/orders/${orderId}/messages/${msgId}/report`)
				.set(m.buyer.auth)
				.send({ reason: 'SCAM', note: 'asking for more money' })
				.expect(200);
			expect(r.body.items[0].reportedByMe).toBe(true);
		}
		const intruder = await loginAs(t, '03001110003');
		await expectNotYours(
			t,
			'post',
			`/v1/orders/${orderId}/messages/${msgId}/report`,
			intruder.accessToken,
			{
				reason: 'SPAM',
			},
		);

		const catalog = await loginAdmin(t, 'catalog@qareebgo.test', 'CATALOG');
		await request(t.http).get('/v1/admin/chat-reports').set(catalog.auth).expect(403);
		const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
		const list = await request(t.http).get('/v1/admin/chat-reports').set(support.auth).expect(200);
		expect(list.body.items).toEqual([
			expect.objectContaining({
				orderId,
				messageId: msgId,
				reason: 'SCAM',
				from: 'SHOP',
				status: 'OPEN',
			}),
		]);
		const chat = await request(t.http)
			.get(`/v1/admin/orders/${orderId}/messages`)
			.set(support.auth)
			.expect(200);
		expect(chat.body).toMatchObject({
			locked: false,
			items: [expect.objectContaining({ reports: 1 })],
		});
		expect(
			await t.prisma.auditLog.count({ where: { action: 'chat.view', entityId: orderId } }),
		).toBe(1);

		await request(t.http)
			.post(`/v1/admin/chat-reports/${list.body.items[0].id}/resolve`)
			.set(support.auth)
			.send({ action: 'LOCK_CHAT' })
			.expect(200);
		await request(t.http)
			.post(`/v1/admin/chat-reports/${list.body.items[0].id}/resolve`)
			.set(support.auth)
			.send({ action: 'DISMISS' })
			.expect(409);
		const locked = await buyerSend('hello?').expect(409);
		expect(locked.body.error.code).toBe('CHAT_LOCKED');
		const view = await request(t.http)
			.get(`/v1/orders/${orderId}/messages`)
			.set(m.buyer.auth)
			.expect(200);
		expect(view.body).toMatchObject({ locked: true, canSend: false });
		// Staff can unlock it again.
		await request(t.http)
			.post(`/v1/admin/orders/${orderId}/chat-lock`)
			.set(support.auth)
			.send({ locked: false })
			.expect(200);
		await buyerSend('Thanks, sorted').expect(200);
	});
});
