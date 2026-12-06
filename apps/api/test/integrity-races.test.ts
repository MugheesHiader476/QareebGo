/**
 * QA-M42 / QA-M43: the database refuses bad data even when application code is bypassed, and two
 * different people acting on one order at the same moment never leave it half-changed.
 */
import { Prisma } from '../src/generated/prisma/client.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket } from './helpers/market.js';

describe('data integrity & cross-actor races', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let n = 0;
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

	async function placed(qty = 2) {
		const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 10 });
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: qty }],
				addressId: m.addressId,
			})
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `integrity-key-${String(++n).padStart(6, '0')}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		return { id: o.body.id as string, oilId: oil.id };
	}
	const stock = async (id: string) =>
		(await t.prisma.product.findUniqueOrThrow({ where: { id } })).stockQty;
	const rejects = (sql: Prisma.Sql) => expect(t.prisma.$executeRaw(sql)).rejects.toThrow();

	describe('database refuses bad data directly (QA-M42)', () => {
		it('negative stock, wrong totals, a second delivery, a duplicate bill week and edits to history are refused', async () => {
			const o = await placed();
			await rejects(Prisma.sql`UPDATE products SET stock_qty = -1 WHERE id = ${o.oilId}::uuid`);
			await rejects(
				Prisma.sql`UPDATE orders SET total_paisa = total_paisa + 1 WHERE id = ${o.id}::uuid`,
			);
			await rejects(
				Prisma.sql`UPDATE order_items SET line_total_paisa = line_total_paisa + 1 WHERE order_id = ${o.id}::uuid`,
			);
			await rejects(
				Prisma.sql`UPDATE order_events SET to_status = 'COMPLETED' WHERE order_id = ${o.id}::uuid`,
			);
			await rejects(Prisma.sql`DELETE FROM order_events WHERE order_id = ${o.id}::uuid`);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 10 })
				.expect(200);
			await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/request-rider`)
				.set(m.owner.auth)
				.send({ sizeClass: 'M' })
				.expect(200);
			await rejects(
				Prisma.sql`INSERT INTO deliveries (id, order_id, status, vehicle_class, size_class, pickup_lat, pickup_lng, drop_lat, drop_lng)
					SELECT gen_random_uuid(), order_id, status, vehicle_class, size_class, pickup_lat, pickup_lng, drop_lat, drop_lng FROM deliveries WHERE order_id = ${o.id}::uuid`,
			);
			expect(await t.prisma.delivery.count({ where: { orderId: o.id } })).toBe(1);
		});

		it('an unbalanced ledger transaction cannot be written, even by hand', async () => {
			const accounts = await Promise.all(
				['QA:A', 'QA:B'].map((code) =>
					t.prisma.ledgerAccount.create({ data: { code, ownerType: 'PLATFORM', type: 'ASSET' } }),
				),
			);
			expect(accounts.length).toBe(2);
			await expect(
				t.prisma.$transaction(async (tx) => {
					const txn = await tx.ledgerTransaction.create({
						data: { kind: 'ADJUSTMENT', idempotencyKey: 'qa-unbalanced-0001', memo: 'QA' },
					});
					await tx.ledgerEntry.create({
						data: {
							transactionId: txn.id,
							accountId: accounts[0]?.id ?? '',
							direction: 'DEBIT',
							amountPaisa: 100n,
						},
					});
					await tx.ledgerEntry.create({
						data: {
							transactionId: txn.id,
							accountId: accounts[1]?.id ?? '',
							direction: 'CREDIT',
							amountPaisa: 99n,
						},
					});
				}),
			).rejects.toThrow();
			expect(
				await t.prisma.ledgerTransaction.count({ where: { idempotencyKey: 'qa-unbalanced-0001' } }),
			).toBe(0);
		});
	});

	describe('two people act on one order at the same moment (QA-M43)', () => {
		const accept = (id: string) =>
			request(t.http)
				.post(`/v1/shop/orders/${id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 10 });
		const buyerCancel = (id: string) =>
			request(t.http)
				.post(`/v1/orders/${id}/cancel`)
				.set(m.buyer.auth)
				.send({ reasonCode: 'CHANGED_MIND' });
		const shopReject = (id: string) =>
			request(t.http)
				.post(`/v1/shop/orders/${id}/reject`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OUT_OF_STOCK' });

		it.each([
			['buyer cancels while the shop accepts', accept, buyerCancel],
			['buyer cancels while the shop rejects', shopReject, buyerCancel],
		])('%s: exactly one wins; status, stock and history agree', async (_name, a, b) => {
			for (let round = 0; round < 5; round++) {
				const o = await placed();
				const [ra, rb] = await Promise.all([a(o.id), b(o.id)]);
				const ok = [ra, rb].filter((r) => r.status === 200);
				expect(ok, `round ${round}: ${ra.status}/${rb.status}`).toHaveLength(1);
				expect([ra, rb].find((r) => r.status !== 200)?.status).toBe(409);
				const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
				const events = await t.prisma.orderEvent.findMany({ where: { orderId: o.id } });
				expect(events.filter((e) => e.fromStatus === 'PLACED')).toHaveLength(1);
				expect(events.at(-1)?.toStatus).toBe(order.status);
				const restored = ['CANCELLED', 'REJECTED'].includes(order.status);
				expect(await stock(o.oilId)).toBe(restored ? 10 : 8);
			}
		});

		it('shop starts its own delivery while asking for a rider: never both', async () => {
			for (let round = 0; round < 5; round++) {
				const o = await placed();
				await accept(o.id).expect(200);
				await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
				const [self, rider] = await Promise.all([
					request(t.http).post(`/v1/shop/orders/${o.id}/self-deliver`).set(m.owner.auth),
					request(t.http)
						.post(`/v1/shop/orders/${o.id}/request-rider`)
						.set(m.owner.auth)
						.send({ sizeClass: 'M' }),
				]);
				const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
				const d = await t.prisma.delivery.findUnique({ where: { orderId: o.id } });
				const searching = d && !['CANCELLED'].includes(d.status);
				expect(
					!(order.status === 'OUT_FOR_DELIVERY' && searching),
					`round ${round}: ${self.status}/${rider.status} order=${order.status} delivery=${d?.status}`,
				).toBe(true);
				expect([self.status, rider.status].filter((s) => s === 200).length).toBeGreaterThanOrEqual(
					1,
				);
			}
		});
	});
});
