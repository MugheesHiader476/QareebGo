/**
 * Money trail for staff (D-100): every transaction listed with totals and CSV, and the money of
 * one order (commission per item, ledger postings, weekly bill) on the staff order page.
 */
import { nextBillRun } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { MoneyService } from '../src/money/money.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

describe('money trail (D-100)', () => {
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

	async function drain() {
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

	/** An order the shop accepted and packed (not delivered yet). */
	async function packedOrder() {
		const oil = await m.product('cooking-oil', { pricePaisa: 50_000n });
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 2 }],
				addressId: m.addressId,
			})
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `key-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		await request(t.http)
			.post(`/v1/shop/orders/${o.body.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 10 })
			.expect(200);
		await request(t.http).post(`/v1/shop/orders/${o.body.id}/ready`).set(m.owner.auth).expect(200);
		return o.body as { id: string; orderNo: string };
	}

	/** The shop delivers itself with the buyer's code; the charge is posted. */
	async function deliveredOrder() {
		const o = await packedOrder();
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/self-deliver`)
			.set(m.owner.auth)
			.expect(200);
		const code = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth)).body
			.deliveryCode;
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/delivered`)
			.set(m.owner.auth)
			.send({ code })
			.expect(200);
		await drain();
		return o;
	}

	const orderMoney = async (auth: Record<string, string>, id: string) =>
		(await request(t.http).get(`/v1/admin/orders/${id}`).set(auth).expect(200)).body.money;

	it('the staff order page shows commission per item, what QareebGo earns, the posting and the bill', async () => {
		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		const packed = await packedOrder();
		const before = await orderMoney(ops.auth, packed.id);
		expect(before).toMatchObject({ state: 'NOT_YET', postings: [], bill: null });
		expect(before.items).toEqual([
			expect.objectContaining({
				lineTotalPaisa: 100_000,
				commissionBps: 500,
				commissionPaisa: 5_000,
			}),
		]);
		expect(before.commissionPaisa).toBe(5_000);

		const o = await deliveredOrder();
		const after = await orderMoney(ops.auth, o.id);
		expect(after).toMatchObject({
			state: 'CHARGED',
			commissionPaisa: 5_000,
			deliveryCutPaisa: 0,
			riderFeePaisa: null,
			qareebgoEarnsPaisa: 5_000,
			bill: null,
		});
		expect(after.postings).toHaveLength(1);
		expect(after.postings[0]).toMatchObject({
			kind: 'SHOP_DELIVERY_COMMISSION',
			amountPaisa: 5_000,
			commissionPaisa: 5_000,
			order: { id: o.id, orderNo: o.orderNo },
			shop: { id: m.shop.id },
			byStaff: null,
		});
		expect(after.postings[0].lines).toEqual([
			expect.objectContaining({
				direction: 'DEBIT',
				amountPaisa: 5_000,
				label: expect.stringMatching(/^Shop: /),
			}),
			expect.objectContaining({
				direction: 'CREDIT',
				amountPaisa: 5_000,
				label: 'QareebGo commission',
			}),
		]);

		// After Monday's bill run the order shows the bill it is on.
		await t.app.get(MoneyService).generateBills(nextBillRun(new Date()));
		const billed = await orderMoney(ops.auth, o.id);
		expect(billed.bill).toMatchObject({ status: 'ISSUED', amountPaisa: 5_000 });
	});

	it('a cancelled order earns nothing', async () => {
		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		const o = await packedOrder();
		await request(t.http)
			.post(`/v1/admin/orders/${o.id}/cancel`)
			.set(ops.auth)
			.send({ reasonCode: 'TEST', note: 'Buyer asked by phone' })
			.expect(200);
		expect(await orderMoney(ops.auth, o.id)).toMatchObject({
			state: 'NONE',
			qareebgoEarnsPaisa: 0,
			postings: [],
		});
	});

	it('transactions: every posting with totals, filters, paging and CSV; finance staff only', async () => {
		const first = await deliveredOrder();
		const second = await deliveredOrder();
		const fin = await loginAdmin(t, 'fin@test.local', 'FINANCE');
		// A staff credit to the shop is given back out of QareebGo's commission (net Rs 90 left).
		await request(t.http)
			.post(`/v1/admin/shops/${m.shop.id}/adjustments`)
			.set(fin.auth)
			.send({ direction: 'CREDIT', amountPaisa: 1_000, reason: 'Goodwill for a late order' })
			.expect((r) => expect([200, 201]).toContain(r.status));

		const all = await request(t.http)
			.get('/v1/admin/finance/transactions')
			.set(fin.auth)
			.expect(200);
		expect(all.body.totals).toMatchObject({
			count: 3,
			commissionPaisa: 9_000,
			shopPaymentsPaisa: 0,
		});
		expect(all.body.items.map((x: { kind: string }) => x.kind)).toEqual([
			'ADJUSTMENT',
			'SHOP_DELIVERY_COMMISSION',
			'SHOP_DELIVERY_COMMISSION',
		]);
		expect(all.body.items[0]).toMatchObject({
			byStaff: 'Test FINANCE',
			order: null,
			commissionPaisa: -1_000,
		});
		expect(all.body.items[1].order.orderNo).toBe(second.orderNo);

		const kind = await request(t.http)
			.get('/v1/admin/finance/transactions?kind=SHOP_DELIVERY_COMMISSION&limit=1')
			.set(fin.auth)
			.expect(200);
		expect(kind.body.items).toHaveLength(1);
		expect(kind.body.totals.count).toBe(2);
		const next = await request(t.http)
			.get(
				`/v1/admin/finance/transactions?kind=SHOP_DELIVERY_COMMISSION&limit=1&cursor=${kind.body.nextCursor}`,
			)
			.set(fin.auth)
			.expect(200);
		expect(next.body.items[0].order.orderNo).toBe(first.orderNo);
		expect(next.body.nextCursor).toBeNull();

		const future = await request(t.http)
			.get('/v1/admin/finance/transactions?from=2099-01-01')
			.set(fin.auth)
			.expect(200);
		expect(future.body).toMatchObject({ items: [], totals: { count: 0, commissionPaisa: 0 } });

		const csv = await request(t.http)
			.get('/v1/admin/finance/transactions.csv')
			.set(fin.auth)
			.expect(200);
		expect(csv.headers['content-type']).toContain('text/csv');
		expect(csv.text).toContain(first.orderNo);
		expect(csv.text).toContain('QareebGo commission');

		const ops = await loginAdmin(t, 'ops@test.local', 'OPS');
		await request(t.http).get('/v1/admin/finance/transactions').set(ops.auth).expect(403);
		await request(t.http).get('/v1/admin/finance/transactions.csv').set(ops.auth).expect(403);
		await request(t.http)
			.get('/v1/admin/finance/transactions')
			.set(m.owner.auth)
			.expect((r) => expect([401, 403]).toContain(r.status));
	});

	it('finance staff limited to another district see none of these transactions', async () => {
		await deliveredOrder();
		const other = await createDistrict(t.prisma, 'other-district');
		const fin = await loginAdmin(t, 'fin-other@test.local', 'FINANCE', [other.id]);
		const res = await request(t.http)
			.get('/v1/admin/finance/transactions')
			.set(fin.auth)
			.expect(200);
		expect(res.body).toMatchObject({ items: [], totals: { count: 0, commissionPaisa: 0 } });
		const csv = await request(t.http)
			.get('/v1/admin/finance/transactions.csv')
			.set(fin.auth)
			.expect(200);
		expect(csv.text).not.toContain('QareebGo commission');
		const local = await loginAdmin(t, 'fin-local@test.local', 'FINANCE', [m.district.id]);
		const mine = await request(t.http)
			.get('/v1/admin/finance/transactions')
			.set(local.auth)
			.expect(200);
		expect(mine.body.totals.count).toBe(1);
	});
});
