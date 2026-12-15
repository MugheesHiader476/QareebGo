/**
 * Money and order invariants under a random mix of real flows (test plan P3.3–P3.5, 09 §3, rule 3):
 * a seeded random sequence of self deliveries, rider deliveries with cash, staff credits and charges,
 * rejections and buyer cancels, then a weekly bill paid in part. After it, and again after every outbox
 * event is replayed, the ledger and order history must hold:
 *   - every ledger transaction balances, balances equal their entries, all balances add up to zero;
 *   - each shop owes exactly commission + delivery cut + charges − credits − confirmed payments;
 *   - each order's status is its last order_event, the events form an unbroken chain, every order-changing
 *     step has an outbox event, and no order is charged twice.
 * Plus the remaining races: double "I paid", shop and staff confirming rider cash together, and the shop
 * accepting at the moment the 5-minute timer cancels.
 */
import { nextBillRun } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { TimersService } from '../src/events/timers.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { MoneyService } from '../src/money/money.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { drainOutbox, placedOrder, riderDelivered, selfDelivered } from './helpers/flows.js';
import { setupMarket } from './helpers/market.js';

/** Small deterministic PRNG, so a failure can be replayed with the same seed. */
function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let x = Math.imul(a ^ (a >>> 15), 1 | a);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}
const SEED = 20261215;

describe('money and order invariants (P3)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let oilId: string;
	beforeAll(async () => {
		t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
		oilId = (await m.product('cooking-oil', { pricePaisa: 50_000n })).id;
	});
	afterAll(async () => t.close());

	const one = async (sql: Prisma.Sql) =>
		Number((await t.prisma.$queryRaw<{ n: bigint | number | null }[]>(sql))[0]?.n ?? 0);

	const invariants = async () => ({
		unbalancedTransactions: await one(Prisma.sql`
			SELECT count(*) AS n FROM (
				SELECT transaction_id FROM ledger_entries GROUP BY transaction_id
				HAVING sum(CASE WHEN direction = 'DEBIT' THEN amount_paisa ELSE -amount_paisa END) <> 0) x`),
		balanceDrift: await one(Prisma.sql`
			SELECT count(*) AS n FROM ledger_accounts a
			LEFT JOIN account_balances b ON b.account_id = a.id
			LEFT JOIN (SELECT account_id, sum(CASE WHEN direction = 'DEBIT' THEN amount_paisa ELSE -amount_paisa END) AS s
			           FROM ledger_entries GROUP BY account_id) e ON e.account_id = a.id
			WHERE coalesce(b.balance_paisa, 0) <> coalesce(e.s, 0)`),
		sumOfBalances: await one(
			Prisma.sql`SELECT coalesce(sum(balance_paisa), 0) AS n FROM account_balances`,
		),
		statusNotLastEvent: await one(Prisma.sql`
			SELECT count(*) AS n FROM orders o
			WHERE o.status IS DISTINCT FROM (SELECT e.to_status FROM order_events e WHERE e.order_id = o.id
			                                 ORDER BY e.created_at DESC, e.id DESC LIMIT 1)`),
		brokenEventChain: await one(Prisma.sql`
			SELECT count(*) AS n FROM (
				SELECT from_status, lag(to_status) OVER (PARTITION BY order_id ORDER BY created_at, id) AS prev,
				       row_number() OVER (PARTITION BY order_id ORDER BY created_at, id) AS i
				FROM order_events) x
			WHERE (i = 1 AND from_status IS NOT NULL) OR (i > 1 AND from_status IS DISTINCT FROM prev)`),
		eventsWithoutOutbox: await one(Prisma.sql`
			SELECT count(*) AS n FROM order_events e
			WHERE e.to_status IN ('PLACED', 'CONFIRMED', 'REJECTED', 'DELIVERED', 'CANCELLED')
			  AND NOT EXISTS (SELECT 1 FROM outbox x WHERE x.aggregate_type = 'order' AND x.aggregate_id = e.order_id::text)`),
		ordersChargedTwice: await one(Prisma.sql`
			SELECT count(*) AS n FROM (
				SELECT reference_id FROM ledger_transactions
				WHERE kind IN ('ORDER_DELIVERED', 'SHOP_DELIVERY_COMMISSION')
				GROUP BY reference_id HAVING count(*) > 1) x`),
	});
	const CLEAN = {
		unbalancedTransactions: 0,
		balanceDrift: 0,
		sumOfBalances: 0,
		statusNotLastEvent: 0,
		brokenEventChain: 0,
		eventsWithoutOutbox: 0,
		ordersChargedTwice: 0,
	};

	const shopPayable = async () =>
		one(Prisma.sql`
			SELECT b.balance_paisa AS n FROM ledger_accounts a JOIN account_balances b ON b.account_id = a.id
			WHERE a.code = ${`SHOP:${m.shop.id}:PAYABLE`}`);

	/** What the shop must owe from the orders themselves (snapshots), independent of the ledger code. */
	const expectedFromOrders = async () =>
		(await one(Prisma.sql`
			SELECT coalesce(sum(commission_paisa), 0) AS n FROM orders
			WHERE shop_id = ${m.shop.id}::uuid AND status IN ('DELIVERED', 'COMPLETED', 'DISPUTED')`)) +
		(await one(Prisma.sql`
			SELECT coalesce(sum(d.platform_delivery_cut_paisa), 0) AS n FROM deliveries d
			JOIN orders o ON o.id = d.order_id
			WHERE o.shop_id = ${m.shop.id}::uuid AND d.status = 'DELIVERED'`));

	it(`a random mix of flows keeps every invariant (seed ${SEED})`, async () => {
		const rnd = mulberry32(SEED);
		const fin = await loginAdmin(t, 'fin-invariants@qareebgo.test', 'FINANCE');
		let adjustments = 0; // + charge, − credit
		let adj = 0;
		const steps: string[] = [];
		for (let i = 0; i < 14; i++) {
			const r = rnd();
			if (r < 0.3) {
				await selfDelivered(t, m, oilId, 1 + Math.floor(rnd() * 3));
				steps.push('self');
			} else if (r < 0.6) {
				const qty = 1 + Math.floor(rnd() * 3);
				await riderDelivered(t, m, oilId, { qty, cash: rnd() < 0.5 ? 0 : 10_000 * qty });
				steps.push('rider');
			} else if (r < 0.75) {
				const amount = 100 + Math.floor(rnd() * 5_000);
				const direction = rnd() < 0.5 ? 'CREDIT' : 'CHARGE';
				await request(t.http)
					.post(`/v1/admin/shops/${m.shop.id}/adjustments`)
					.set(fin.auth)
					.set('Idempotency-Key', `invariant-adjust-${String(++adj).padStart(6, '0')}`)
					.send({ direction, amountPaisa: amount, reason: 'invariant test step' })
					.expect(200);
				adjustments += direction === 'CHARGE' ? amount : -amount;
				steps.push(direction.toLowerCase());
			} else if (r < 0.88) {
				const o = await placedOrder(t, m, oilId);
				await request(t.http)
					.post(`/v1/orders/${o.id}/cancel`)
					.set(m.buyer.auth)
					.send({ reasonCode: 'CHANGED_MIND' })
					.expect(200);
				steps.push('cancel');
			} else {
				const o = await placedOrder(t, m, oilId);
				await request(t.http)
					.post(`/v1/shop/orders/${o.id}/reject`)
					.set(m.owner.auth)
					.send({ reasonCode: 'OUT_OF_STOCK' })
					.expect(200);
				steps.push('reject');
			}
		}
		await drainOutbox(t);
		expect(steps.filter((s) => s === 'self' || s === 'rider').length).toBeGreaterThan(3);

		// Weekly bill, paid in part and confirmed.
		await t.app.get(MoneyService).generateBills(nextBillRun(new Date()));
		const bill = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills[0] as {
			id: string;
			amountPaisa: number;
		};
		let confirmed = 0;
		if (bill && bill.amountPaisa > 1) {
			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'EASYPAISA', referenceNo: 'EP555001' })
				.expect(200);
			confirmed = Math.floor(bill.amountPaisa / 2);
			await request(t.http)
				.post(`/v1/admin/bills/${bill.id}/confirm`)
				.set(fin.auth)
				.send({ amountPaisa: confirmed })
				.expect(200);
		}
		await drainOutbox(t);

		const owed = (await expectedFromOrders()) + adjustments - confirmed;
		expect({ steps, ...(await invariants()) }).toEqual({ steps, ...CLEAN });
		expect(await shopPayable()).toBe(owed);
		const money = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body;
		expect(
			money.balance.state === 'CREDIT' ? -money.balance.amountPaisa : money.balance.amountPaisa,
		).toBe(owed);

		// Replaying every event (worker retry, duplicate delivery) posts nothing new.
		const ledgerRows = await t.prisma.ledgerEntry.count();
		await t.prisma.outboxEvent.updateMany({ data: { publishedAt: null } });
		await drainOutbox(t);
		expect(await t.prisma.ledgerEntry.count()).toBe(ledgerRows);
		expect(await shopPayable()).toBe(owed);
		expect(await invariants()).toEqual(CLEAN);
	});

	it('pressing "I paid" twice at once leaves one open payment and no ledger change', async () => {
		await selfDelivered(t, m, oilId);
		await drainOutbox(t);
		await t.app.get(MoneyService).generateBills(nextBillRun(new Date(Date.now() + 7 * 86_400_000)));
		const bills = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills as {
			id: string;
			status: string;
		}[];
		const open = bills.find((b) => b.status === 'ISSUED');
		expect(open).toBeDefined();
		const entries = await t.prisma.ledgerEntry.count();
		const pay = (ref: string) =>
			request(t.http)
				.post(`/v1/shop/bills/${open!.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'JAZZCASH', referenceNo: ref });
		const res = await Promise.all([pay('JC100001'), pay('JC100002')]);
		expect(res.every((r) => r.status === 200 || r.status === 409)).toBe(true);
		expect(res.some((r) => r.status === 200)).toBe(true);
		const row = await t.prisma.shopBill.findUniqueOrThrow({ where: { id: open!.id } });
		expect(row.status).toBe('PAYMENT_SUBMITTED');
		expect(await t.prisma.ledgerEntry.count()).toBe(entries);
	});

	it('shop and staff confirm the rider’s cash at the same moment: it is taken off once', async () => {
		const d = await riderDelivered(t, m, oilId, { cash: 25_000, phone: '03002220009' });
		const cash = async () =>
			Number(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: d.rider.id } }))
					.cashInHandPaisa,
			);
		const before = await cash();
		expect(before).toBeGreaterThanOrEqual(25_000);
		const ops = await loginAdmin(t, 'ops-invariants@qareebgo.test', 'OPS');
		const res = await Promise.all([
			request(t.http).post(`/v1/shop/orders/${d.order.id}/rider-cash`).set(m.owner.auth),
			request(t.http).post(`/v1/admin/deliveries/${d.deliveryId}/cash-handover`).set(ops.auth),
		]);
		expect(res.map((r) => r.status).every((s) => s < 300)).toBe(true);
		expect(await cash()).toBe(before - 25_000);
	});

	it('the shop accepts at the moment the 5-minute timer cancels: exactly one wins', async () => {
		const timers = t.app.get(TimersService);
		for (let i = 0; i < 5; i++) {
			const o = await placedOrder(t, m, oilId);
			const [accept] = await Promise.all([
				request(t.http)
					.post(`/v1/shop/orders/${o.id}/accept`)
					.set(m.owner.auth)
					.send({ prepMinutes: 10 }),
				timers.fire({ timer: 'order.shop-timeout', entityId: o.id, version: 1 }).catch(() => false),
			]);
			const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
			expect(['CONFIRMED', 'CANCELLED']).toContain(order.status);
			expect(accept.status === 200).toBe(order.status === 'CONFIRMED');
			const events = await t.prisma.orderEvent.count({ where: { orderId: o.id } });
			expect(events).toBe(2); // PLACED → one of CONFIRMED / CANCELLED, never both
		}
		expect(await invariants()).toEqual(CLEAN);
	});
});
