/**
 * M5 — Money under the owner's model (D-074): charges posted on delivery, weekly shop bills and
 * payments, reconciliation, rider cash handover, ratings and complaints.
 */
import { DEFAULT_DELIVERY_FEE_RULES, applyBps, nextBillRun } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { TimersService } from '../src/events/timers.service.js';
import { MoneyService } from '../src/money/money.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createShop } from './helpers/catalog.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { uploadPhoto } from './helpers/files.js';
import { BUYER_POINT, SHOP_POINT, setupMarket } from './helpers/market.js';

const NEAR = { lat: 31.5255, lng: 74.35 };
const DAY = 86_400_000;
/** The coming Monday 00:05 PKT (bills this week, whatever weekday the tests run on). */
const firstBillRun = () => nextBillRun(new Date());
/** The Monday after that (bills next week). */
const secondBillRun = () => new Date(nextBillRun(new Date()).getTime() + 7 * DAY);

describe('money (M5)', () => {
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

	const balance = async (code: string) =>
		Number(
			(await t.prisma.ledgerAccount.findUnique({ where: { code }, include: { balance: true } }))
				?.balance?.balancePaisa ?? 0n,
		);

	async function packedOrder(qty = 2) {
		const oil = await m.product('cooking-oil', { pricePaisa: 50_000n });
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
			.set('Idempotency-Key', `key-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		await request(t.http)
			.post(`/v1/shop/orders/${o.body.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 10 })
			.expect(200);
		await request(t.http).post(`/v1/shop/orders/${o.body.id}/ready`).set(m.owner.auth).expect(200);
		return o.body as { id: string; orderNo: string; totalPaisa: number };
	}

	/** Shop delivers itself with the buyer's code. */
	async function selfDelivered() {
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
		return o;
	}

	/** A QareebGo rider delivers (cash = what the shop asked the rider to collect). */
	async function riderDelivered(cash = 0) {
		const r = await loginAs(t, '03002220001');
		const existing = await t.prisma.riderProfile.findUnique({ where: { userId: r.userId } });
		const rider =
			existing ??
			(await t.prisma.riderProfile.create({
				data: {
					userId: r.userId,
					districtId: m.district.id,
					vehicleClass: 'BIKE',
					vehicleNumber: 'LEB-1',
					status: 'ACTIVE',
				},
			}));
		await t.prisma.user.update({ where: { id: r.userId }, data: { fullName: 'Bilal Rider' } });
		await request(t.http)
			.post('/v1/rider/availability')
			.set(r.auth)
			.send({ online: true })
			.expect(204);
		await request(t.http)
			.post('/v1/rider/location')
			.set(r.auth)
			.send({ points: [{ ...NEAR, at: new Date().toISOString() }] })
			.expect(200);
		const o = await packedOrder();
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/request-rider`)
			.set(m.owner.auth)
			.send({ sizeClass: 'M', cashToCollectPaisa: cash })
			.expect(200);
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/accept`)
			.set(r.auth)
			.set('Idempotency-Key', `accept-${d.id}-x`)
			.expect(200);
		const pickupCode = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth)).body
			.delivery.pickupCode;
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/pickup`)
			.set(r.auth)
			.send({ code: pickupCode, photoFileId: await uploadPhoto(t, r.auth, 'PROOF'), ...SHOP_POINT })
			.expect(200);
		const buyerCode = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth)).body
			.deliveryCode;
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/deliver`)
			.set(r.auth)
			.send({
				code: buyerCode,
				photoFileId: await uploadPhoto(t, r.auth, 'PROOF'),
				cashCollectedPaisa: cash,
				...BUYER_POINT,
			})
			.expect(200);
		return {
			order: o,
			delivery: await t.prisma.delivery.findUniqueOrThrow({ where: { id: d.id } }),
			rider,
			riderAuth: r,
		};
	}

	describe('postings (5.1, 5.2)', () => {
		it('rider delivery: the shop owes commission + delivery cut; posting twice changes nothing', async () => {
			const { order, delivery } = await riderDelivered();
			await drain();
			await drain();
			const o = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
			const c = Number(o.commissionPaisa);
			const p = Number(delivery.platformDeliveryCutPaisa);
			expect(c).toBe(applyBps(100_000, 500));
			expect(p).toBe(
				applyBps(Number(o.deliveryFeePaisa), DEFAULT_DELIVERY_FEE_RULES.BIKE.platformCutBps),
			);
			expect(await balance(`SHOP:${m.shop.id}:PAYABLE`)).toBe(c + p);
			expect(await balance('PLATFORM:COMMISSION_REVENUE')).toBe(-c);
			expect(await balance('PLATFORM:DELIVERY_REVENUE')).toBe(-p);
			expect(await t.prisma.ledgerTransaction.count()).toBe(1);
		});

		it('shop self-delivery: commission only', async () => {
			const o = await selfDelivered();
			await drain();
			const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
			expect(await balance(`SHOP:${m.shop.id}:PAYABLE`)).toBe(Number(order.commissionPaisa));
			const txn = await t.prisma.ledgerTransaction.findFirstOrThrow();
			expect(txn.kind).toBe('SHOP_DELIVERY_COMMISSION');
		});

		it('ledger rows cannot be changed or deleted (database refuses)', async () => {
			await selfDelivered();
			await drain();
			await expect(
				t.prisma.$executeRaw`UPDATE ledger_entries SET amount_paisa = 1`,
			).rejects.toThrow();
			await expect(t.prisma.$executeRaw`DELETE FROM ledger_transactions`).rejects.toThrow();
		});
	});

	describe('weekly bills (5.4)', () => {
		it('Monday bill → shop pays with a reference → staff confirm (part payment leaves the rest owed)', async () => {
			const o = await selfDelivered();
			await drain();
			const owed = await balance(`SHOP:${m.shop.id}:PAYABLE`);
			const money = t.app.get(MoneyService);
			// Run the bill job "next Monday": the order's week is billed once.
			expect(await money.generateBills(firstBillRun())).toBe(1);
			expect(await money.generateBills(firstBillRun())).toBe(0);

			const view = await request(t.http).get('/v1/shop/money').set(m.owner.auth).expect(200);
			expect(view.body.balance).toEqual({ state: 'OWES', amountPaisa: owed });
			expect(view.body.payTo).toBeNull(); // owner has not set the account yet → "contact QareebGo"
			const bill = view.body.bills[0];
			expect(bill).toMatchObject({
				status: 'ISSUED',
				ordersCount: 1,
				amountPaisa: owed,
				commissionPaisa: owed,
			});
			const statement = await request(t.http)
				.get(`/v1/shop/bills/${bill.id}`)
				.set(m.owner.auth)
				.expect(200);
			expect(statement.body.lines).toEqual([
				expect.objectContaining({ orderNo: o.orderNo, amountPaisa: owed }),
			]);
			// The sale the commission was taken on (5 % of the goods): the shop can see what it pays for.
			const sale = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
			expect(statement.body.lines[0].orderItemsPaisa).toBe(Number(sale.itemsSubtotalPaisa));
			// Another shop owner cannot read this bill.
			const stranger = await loginAs(t, '03001119999', 'SHOP_OWNER');
			await request(t.http).get(`/v1/shop/bills/${bill.id}`).set(stranger.auth).expect(404);

			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'EASYPAISA', referenceNo: 'EP123456' })
				.expect(200);
			const fin = await loginAdmin(t, 'finance@qareebgo.test', 'FINANCE');
			const list = await request(t.http)
				.get('/v1/admin/bills?status=PAYMENT_SUBMITTED')
				.set(fin.auth)
				.expect(200);
			expect(list.body.items[0]).toMatchObject({
				id: bill.id,
				payment: { referenceNo: 'EP123456' },
			});
			const part = owed - 100;
			const confirmed = await request(t.http)
				.post(`/v1/admin/bills/${bill.id}/confirm`)
				.set(fin.auth)
				.send({ amountPaisa: part })
				.expect(200);
			expect(confirmed.body.bill.status).toBe('PAID');
			expect(confirmed.body.shopBalancePaisa).toBe(100);
			expect(await balance('PLATFORM:CASH')).toBe(part);
			await request(t.http)
				.post(`/v1/admin/bills/${bill.id}/confirm`)
				.set(fin.auth)
				.send({ amountPaisa: 1 })
				.expect(409);
			// OPS cannot touch money.
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await request(t.http).get('/v1/admin/bills').set(ops.auth).expect(403);
		});

		it('rejecting a wrong reference sends the bill back; waiving credits the shop', async () => {
			await selfDelivered();
			await drain();
			await t.app.get(MoneyService).generateBills(firstBillRun());
			const bill = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills[0];
			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'JAZZCASH', referenceNo: 'WRONG1' })
				.expect(200);
			const sup = await loginAdmin(t, 'super@qareebgo.test', 'SUPER_ADMIN');
			const back = await request(t.http)
				.post(`/v1/admin/bills/${bill.id}/reject-payment`)
				.set(sup.auth)
				.send({ reason: 'No such payment' })
				.expect(200);
			expect(back.body.bill).toMatchObject({ status: 'ISSUED', payment: null });
			const waived = await request(t.http)
				.post(`/v1/admin/bills/${bill.id}/waive`)
				.set(sup.auth)
				.send({ reason: 'First week free' })
				.expect(200);
			expect(waived.body.bill.status).toBe('WAIVED');
			expect(waived.body.shopBalancePaisa).toBe(0);
		});

		it('another shop cannot see or pay this bill (404)', async () => {
			await selfDelivered();
			await drain();
			await t.app.get(MoneyService).generateBills(firstBillRun());
			const bill = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills[0];
			const other = await loginAs(t, '03001110005');
			await t.prisma.shop.create({
				data: {
					ownerUserId: other.userId,
					districtId: m.district.id,
					name: 'Other',
					slug: 'other-m5',
					lat: 31.52,
					lng: 74.35,
					status: 'ACTIVE',
				},
			});
			await expectNotYours(t, 'get', `/v1/shop/bills/${bill.id}`, other.accessToken);
			await expectNotYours(t, 'post', `/v1/shop/bills/${bill.id}/pay`, other.accessToken, {
				method: 'EASYPAISA',
				referenceNo: 'X1234',
			});
		});
	});

	describe('rider cash handover (5.3)', () => {
		it('cash collected by the rider shows at the shop until the shop confirms it came back', async () => {
			const { order, rider } = await riderDelivered(60_000);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }))
					.cashInHandPaisa,
			).toBe(60_000n);
			const view = await request(t.http).get('/v1/shop/money').set(m.owner.auth).expect(200);
			expect(view.body.cashWithRiders).toEqual([
				expect.objectContaining({
					orderNo: order.orderNo,
					amountPaisa: 60_000,
					riderName: 'Bilal Rider',
				}),
			]);
			const other = await loginAs(t, '03001110005');
			await t.prisma.shop.create({
				data: {
					ownerUserId: other.userId,
					districtId: m.district.id,
					name: 'Other',
					slug: 'other-cash',
					lat: 31.52,
					lng: 74.35,
					status: 'ACTIVE',
				},
			});
			await expectNotYours(t, 'post', `/v1/shop/orders/${order.id}/rider-cash`, other.accessToken);
			await request(t.http)
				.post(`/v1/shop/orders/${order.id}/rider-cash`)
				.set(m.owner.auth)
				.expect(204);
			await request(t.http)
				.post(`/v1/shop/orders/${order.id}/rider-cash`)
				.set(m.owner.auth)
				.expect(204); // twice is fine
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }))
					.cashInHandPaisa,
			).toBe(0n);
			expect(
				(await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.cashWithRiders,
			).toEqual([]);
		});
	});

	describe('reconciliation (5.5)', () => {
		it('posts charges that are missing, corrects rider cash drift, and reports all checks', async () => {
			const o = await selfDelivered(); // not drained → no posting yet
			const { rider } = await riderDelivered(0);
			await t.prisma.riderProfile.update({
				where: { id: rider.id },
				data: { cashInHandPaisa: 12_345n },
			});
			const fin = await loginAdmin(t, 'finance@qareebgo.test', 'FINANCE');
			const run = await request(t.http)
				.post('/v1/admin/finance/reconciliation')
				.set(fin.auth)
				.expect(200);
			// The drifted rider figure is reported once (and fixed).
			expect(run.body.ok).toBe(false);
			expect(
				run.body.checks.find((c: { name: string }) => c.name.startsWith('Every delivered order'))
					.fixed,
			).toBe(2);
			expect(run.body.checks.find((c: { name: string }) => c.name.startsWith('Riders')).fixed).toBe(
				1,
			);
			expect(
				await t.prisma.ledgerTransaction.count({ where: { idempotencyKey: `delivered:${o.id}` } }),
			).toBe(1);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }))
					.cashInHandPaisa,
			).toBe(0n);
			const again = await request(t.http)
				.post('/v1/admin/finance/reconciliation')
				.set(fin.auth)
				.expect(200);
			expect(again.body.ok).toBe(true);
			expect(again.body.checks.every((c: { fixed: number }) => c.fixed === 0)).toBe(true);
			const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
			const report = await request(t.http)
				.get(`/v1/admin/finance/report?from=${today}&to=${today}`)
				.set(fin.auth)
				.expect(200);
			expect(report.body).toMatchObject({
				ordersDelivered: 2,
				byShop: [expect.objectContaining({ orders: 2 })],
			});
			expect(report.body.outstandingPaisa).toBe(await balance(`SHOP:${m.shop.id}:PAYABLE`));
			const csv = await request(t.http)
				.get(`/v1/admin/finance/report.csv?from=${today}&to=${today}`)
				.set(fin.auth)
				.expect(200);
			expect(csv.headers['content-type']).toContain('text/csv');
			expect(csv.text).toContain('Commission (Rs)');
		});
	});

	describe('ratings & complaints (5.6)', () => {
		it('buyer rates shop and rider once after delivery; ratings show on the shop page', async () => {
			const fresh = await packedOrder();
			await request(t.http)
				.post(`/v1/orders/${fresh.id}/reviews`)
				.set(m.buyer.auth)
				.send({ shop: { stars: 5 } })
				.expect(409);
			const { order, rider } = await riderDelivered();
			const state = await request(t.http)
				.get(`/v1/orders/${order.id}/after-sales`)
				.set(m.buyer.auth)
				.expect(200);
			expect(state.body).toMatchObject({ canReview: true, canRateRider: true, canComplain: true });
			await request(t.http)
				.post(`/v1/orders/${order.id}/reviews`)
				.set(m.buyer.auth)
				.send({
					shop: { stars: 4, tags: ['FRESH'], comment: 'Good. Call me 0300-1234567' },
					rider: { stars: 5, tags: ['POLITE'] },
				})
				.expect(200);
			await request(t.http)
				.post(`/v1/orders/${order.id}/reviews`)
				.set(m.buyer.auth)
				.send({ shop: { stars: 1 } })
				.expect(409);
			expect(
				(await t.prisma.shop.findUniqueOrThrow({ where: { id: m.shop.id } })).ratingCount,
			).toBe(1);
			expect(
				Number(
					(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } })).ratingAvg,
				),
			).toBe(5);
			const pub = await request(t.http).get(`/v1/shops/${m.shop.id}/reviews`).expect(200);
			expect(pub.body).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
			expect(pub.body.items[0].comment).not.toContain('1234567');
			const other = await loginAs(t, '03001110006');
			await expectNotYours(t, 'post', `/v1/orders/${order.id}/reviews`, other.accessToken, {
				shop: { stars: 1 },
			});
		});

		it('complaint within 24 h → DISPUTED; shop answers; staff resolve with a credit and a rider strike', async () => {
			const { order, rider } = await riderDelivered();
			await drain();
			const before = await balance(`SHOP:${m.shop.id}:PAYABLE`);
			const opened = await request(t.http)
				.post(`/v1/orders/${order.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'MISSING_ITEM', message: 'One oil bottle was missing' })
				.expect(201);
			expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
				'DISPUTED',
			);
			await request(t.http)
				.post(`/v1/orders/${order.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'OTHER', message: 'again again' })
				.expect(409);
			const id = opened.body.id;
			const shopList = await request(t.http).get('/v1/shop/tickets').set(m.owner.auth).expect(200);
			expect(shopList.body.items[0]).toMatchObject({ id, status: 'OPEN' });
			const answered = await request(t.http)
				.post(`/v1/shop/tickets/${id}/messages`)
				.set(m.owner.auth)
				.send({ message: 'Sorry, refunded Rs 500 by Easypaisa' })
				.expect(200);
			expect(answered.body.messages.map((x: { from: string }) => x.from)).toEqual([
				'BUYER',
				'SHOP',
			]);
			const other = await loginAs(t, '03001110006');
			await expectNotYours(t, 'get', `/v1/tickets/${id}`, other.accessToken);
			await expectNotYours(t, 'get', `/v1/shop/tickets/${id}`, other.accessToken);
			await expectNotYours(t, 'post', `/v1/tickets/${id}/messages`, other.accessToken, {
				message: 'hello',
			});
			await createShop(t.prisma, other.userId, m.district.id);
			await expectNotYours(t, 'get', `/v1/shop/tickets/${id}`, other.accessToken);
			await expectNotYours(t, 'post', `/v1/shop/tickets/${id}/messages`, other.accessToken, {
				message: 'hello',
			});

			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			const resolved = await request(t.http)
				.post(`/v1/admin/tickets/${id}/resolve`)
				.set(support.auth)
				.send({
					outcome: 'RESOLVED',
					resolution: 'Shop refunded the buyer for the missing bottle',
					shopCreditPaisa: 2_500,
					riderStrike: true,
				})
				.expect(200);
			expect(resolved.body.status).toBe('RESOLVED');
			expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
				'COMPLETED',
			);
			expect(await balance(`SHOP:${m.shop.id}:PAYABLE`)).toBe(before - 2_500);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } })).strikeCount,
			).toBe(1);
			await request(t.http)
				.post(`/v1/tickets/${id}/messages`)
				.set(m.buyer.auth)
				.send({ message: 'thanks' })
				.expect(409);
		});

		it('no complaint after 24 hours', async () => {
			const o = await selfDelivered();
			await t.prisma.order.update({
				where: { id: o.id },
				data: { deliveredAt: new Date(Date.now() - 25 * 3_600_000) },
			});
			await request(t.http)
				.post(`/v1/orders/${o.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'DAMAGED', message: 'Broken bottle' })
				.expect(409);
		});
	});
	describe('bills follow the balance (carry-over, waivers, overpayment, missed Monday)', () => {
		const bills = async () =>
			(await request(t.http).get('/v1/shop/money').set(m.owner.auth).expect(200)).body.bills as {
				id: string;
				amountPaisa: number;
				carriedPaisa: number;
				periodStart: string;
				status: string;
			}[];

		it('the unpaid rest of a part payment comes on the next bill, even with no new orders', async () => {
			await selfDelivered();
			await drain();
			const money = t.app.get(MoneyService);
			await money.generateBills(firstBillRun());
			const [first] = await bills();
			const fin = await loginAdmin(t, 'finance@qareebgo.test', 'FINANCE');
			await request(t.http)
				.post(`/v1/admin/bills/${first?.id}/confirm`)
				.set(fin.auth)
				.send({ amountPaisa: (first?.amountPaisa ?? 0) - 100 })
				.expect(200);
			expect(await money.generateBills(secondBillRun())).toBe(1);
			const [second] = await bills();
			expect(second).toMatchObject({ amountPaisa: 100, carriedPaisa: 100, status: 'ISSUED' });
		});

		it('a waived bill is not billed again, and does not reduce the next bill', async () => {
			await selfDelivered();
			await drain();
			const money = t.app.get(MoneyService);
			await money.generateBills(firstBillRun());
			const [first] = await bills();
			const sup = await loginAdmin(t, 'super@qareebgo.test', 'SUPER_ADMIN');
			await request(t.http)
				.post(`/v1/admin/bills/${first?.id}/waive`)
				.set(sup.auth)
				.send({ reason: 'Launch week' })
				.expect(200);
			expect(await money.generateBills(secondBillRun())).toBe(0);
		});

		it('an overpayment lowers the next bill', async () => {
			await selfDelivered();
			await drain();
			const money = t.app.get(MoneyService);
			await money.generateBills(firstBillRun());
			const [first] = await bills();
			const fin = await loginAdmin(t, 'finance@qareebgo.test', 'FINANCE');
			await request(t.http)
				.post(`/v1/admin/bills/${first?.id}/confirm`)
				.set(fin.auth)
				.send({ amountPaisa: (first?.amountPaisa ?? 0) + 500 })
				.expect(200);
			await selfDelivered();
			await drain();
			const owed = await balance(`SHOP:${m.shop.id}:PAYABLE`);
			await money.generateBills(secondBillRun());
			const [second] = await bills();
			expect(second?.amountPaisa).toBe(owed);
			expect(owed).toBeLessThan(
				Number(
					(await t.prisma.order.findFirstOrThrow({ orderBy: { id: 'desc' } })).commissionPaisa,
				),
			);
		});

		it('a worker that starts after a missed Monday still makes last week’s bill', async () => {
			// A charge from 8 days ago (inserted directly: ledger rows cannot be back-dated by update).
			const acct = await t.prisma.ledgerAccount.upsert({
				where: { code: `SHOP:${m.shop.id}:PAYABLE` },
				create: {
					code: `SHOP:${m.shop.id}:PAYABLE`,
					ownerType: 'SHOP',
					ownerId: m.shop.id,
					type: 'LIABILITY',
				},
				update: {},
			});
			const rev = await t.prisma.ledgerAccount
				.findUniqueOrThrow({ where: { code: 'PLATFORM:COMMISSION_REVENUE' } })
				.catch(() =>
					t.prisma.ledgerAccount.create({
						data: { code: 'PLATFORM:COMMISSION_REVENUE', ownerType: 'PLATFORM', type: 'REVENUE' },
					}),
				);
			const when = new Date(Date.now() - 8 * DAY);
			await t.prisma.$transaction(async (tx) => {
				const txn = await tx.ledgerTransaction.create({
					data: {
						kind: 'ADJUSTMENT',
						idempotencyKey: 'old-charge',
						memo: 'old charge',
						createdAt: when,
					},
				});
				await tx.ledgerEntry.createMany({
					data: [
						{
							transactionId: txn.id,
							accountId: acct.id,
							direction: 'DEBIT',
							amountPaisa: 7_000n,
							createdAt: when,
						},
						{
							transactionId: txn.id,
							accountId: rev.id,
							direction: 'CREDIT',
							amountPaisa: 7_000n,
							createdAt: when,
						},
					],
				});
			});
			await t.app.get(TimersService).reconcileAll();
			const [bill] = await bills();
			expect(bill).toMatchObject({ amountPaisa: 7_000, status: 'ISSUED' });
		});
	});

	describe('photos: payment screenshot and complaint photo (private, watermarked for staff)', () => {
		it('shop sends a screenshot; buyer a complaint photo; staff see watermarked copies, each view audited', async () => {
			await selfDelivered();
			await drain();
			await t.app.get(MoneyService).generateBills(firstBillRun());
			const bill = (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills[0];
			const proof = await uploadPhoto(t, m.owner.auth, 'DEPOSIT_PROOF');
			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'EASYPAISA', referenceNo: 'EP7777', proofFileId: proof })
				.expect(200);
			const fin = await loginAdmin(t, 'finance@qareebgo.test', 'FINANCE');
			const img = await request(t.http)
				.get(`/v1/admin/bills/${bill.id}/proof`)
				.set(fin.auth)
				.expect(200);
			expect(img.headers['content-type']).toContain('image/jpeg');
			expect(await t.prisma.auditLog.count({ where: { action: 'bill.proof.view' } })).toBe(1);

			const o = await selfDelivered();
			const photo = await uploadPhoto(t, m.buyer.auth, 'TICKET');
			const tk = await request(t.http)
				.post(`/v1/orders/${o.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'DAMAGED', message: 'Bottle broken', photoFileId: photo })
				.expect(201);
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			const msgId = tk.body.messages[0].id;
			await request(t.http)
				.get(`/v1/admin/tickets/${tk.body.id}/messages/${msgId}/photo`)
				.set(support.auth)
				.expect(200);
			await request(t.http)
				.get(`/v1/admin/tickets/${tk.body.id}/messages/${msgId}/photo`)
				.set(fin.auth)
				.expect(403);
			// A KYC photo cannot be used as a payment proof.
			const kyc = await uploadPhoto(t, m.owner.auth, 'KYC');
			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'EASYPAISA', referenceNo: 'EP8888', proofFileId: kyc })
				.expect(422);
		});
	});
	describe('review fixes (white-box: races and abuse)', () => {
		async function issuedBill() {
			await selfDelivered();
			await drain();
			await t.app.get(MoneyService).generateBills(firstBillRun());
			return (await request(t.http).get('/v1/shop/money').set(m.owner.auth)).body.bills[0] as {
				id: string;
				amountPaisa: number;
			};
		}

		it('confirm and forgive at the same moment: exactly one wins, the shop is credited once', async () => {
			const bill = await issuedBill();
			const sup = await loginAdmin(t, 'super@qareebgo.test', 'SUPER_ADMIN');
			const [a, b] = await Promise.all([
				request(t.http)
					.post(`/v1/admin/bills/${bill.id}/confirm`)
					.set(sup.auth)
					.send({ amountPaisa: bill.amountPaisa }),
				request(t.http)
					.post(`/v1/admin/bills/${bill.id}/waive`)
					.set(sup.auth)
					.send({ reason: 'race test' }),
			]);
			expect([a.status, b.status].sort()).toEqual([200, 409]);
			expect(await balance(`SHOP:${m.shop.id}:PAYABLE`)).toBe(0);
			expect(
				await t.prisma.ledgerTransaction.count({
					where: { referenceType: 'shop_bill', referenceId: bill.id },
				}),
			).toBe(1);
		});

		it('confirm and "send back" at the same moment: a paid bill is never reopened', async () => {
			const bill = await issuedBill();
			await request(t.http)
				.post(`/v1/shop/bills/${bill.id}/pay`)
				.set(m.owner.auth)
				.send({ method: 'EASYPAISA', referenceNo: 'EP-RACE' })
				.expect(200);
			const sup = await loginAdmin(t, 'super@qareebgo.test', 'SUPER_ADMIN');
			await Promise.all([
				request(t.http)
					.post(`/v1/admin/bills/${bill.id}/confirm`)
					.set(sup.auth)
					.send({ amountPaisa: bill.amountPaisa }),
				request(t.http)
					.post(`/v1/admin/bills/${bill.id}/reject-payment`)
					.set(sup.auth)
					.send({ reason: 'race test' }),
			]);
			const row = await t.prisma.shopBill.findUniqueOrThrow({ where: { id: bill.id } });
			const paid = await t.prisma.ledgerTransaction.count({
				where: { idempotencyKey: `bill-paid:${bill.id}` },
			});
			// Either confirmed (PAID + one payment) or sent back (ISSUED + no payment) — never both.
			expect(row.status === 'PAID' ? paid : 1 - paid).toBe(1);
		});

		it('a shop owner cannot order at all (and so cannot rate their own shop) — D-082', async () => {
			const address = await request(t.http)
				.post('/v1/me/addresses')
				.set(m.owner.auth)
				.send({ landmarkText: 'Home of the owner', lat: 31.53, lng: 74.35, isDefault: true })
				.expect(409);
			expect(address.body.error.code).toBe('ACCOUNT_TYPE_MISMATCH');
			const oil = await m.product('cooking-oil');
			const q = await request(t.http)
				.post('/v1/checkout/quote')
				.set(m.owner.auth)
				.send({
					shopId: m.shop.id,
					items: [{ productId: oil.id, quantity: 1 }],
					addressId: m.addressId,
				})
				.expect(409);
			expect(q.body.error.details).toEqual({ registeredAs: 'SHOP_OWNER' });
			await request(t.http)
				.post('/v1/orders')
				.set(m.owner.auth)
				.set('Idempotency-Key', 'self-order-00000000-0000-4000-8000-000000000001')
				.send({ quoteId: '00000000-0000-4000-8000-000000000000', paymentMethod: 'COD' })
				.expect(409);
		});

		it('staff cannot write into a complaint that is already closed', async () => {
			const o = await selfDelivered();
			const tk = await request(t.http)
				.post(`/v1/orders/${o.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'OTHER', message: 'Not happy at all' })
				.expect(201);
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			await request(t.http)
				.post(`/v1/admin/tickets/${tk.body.id}/resolve`)
				.set(support.auth)
				.send({ outcome: 'REJECTED', resolution: 'Order was complete' })
				.expect(200);
			await request(t.http)
				.post(`/v1/admin/tickets/${tk.body.id}/messages`)
				.set(support.auth)
				.send({ message: 'late note' })
				.expect(409);
			expect((await t.prisma.ticket.findUniqueOrThrow({ where: { id: tk.body.id } })).status).toBe(
				'REJECTED',
			);
		});

		it('delivery-code guesses in parallel are capped at 5', async () => {
			const o = await packedOrder();
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/self-deliver`)
				.set(m.owner.auth)
				.expect(200);
			const res = await Promise.all(
				Array.from({ length: 15 }, (_, i) =>
					request(t.http)
						.post(`/v1/shop/orders/${o.id}/delivered`)
						.set(m.owner.auth)
						.send({ code: String(i).padStart(4, '0') }),
				),
			);
			expect(res.filter((x) => x.status === 200 || x.status === 422).length).toBeLessThanOrEqual(5);
			expect(
				(await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).deliveryCodeTries,
			).toBeLessThanOrEqual(5);
		});
	});
	describe('staff money tools — routes without tests before QA-M12', () => {
		const payable = () => balance(`SHOP:${m.shop.id}:PAYABLE`);
		const adjust = (auth: Record<string, string>, body: object, key?: string) =>
			request(t.http)
				.post(`/v1/admin/shops/${m.shop.id}/adjustments`)
				.set(auth)
				.set(key ? { 'Idempotency-Key': key } : {})
				.send(body);

		it('adjustments: FINANCE credits or charges a shop with a reason; balanced, audited; others refused', async () => {
			await selfDelivered();
			await drain();
			const before = await payable();
			const ops = await loginAdmin(t, 'ops-adj@qareebgo.test', 'OPS');
			await adjust(ops.auth, {
				direction: 'CREDIT',
				amountPaisa: 1_000,
				reason: 'Goodwill',
			}).expect(403);
			const fin = await loginAdmin(t, 'fin-adj@qareebgo.test', 'FINANCE');
			await adjust(fin.auth, { direction: 'CREDIT', amountPaisa: 0, reason: 'Zero' }).expect(400);
			await adjust(fin.auth, { direction: 'CREDIT', amountPaisa: 1_000 }).expect(400);
			await request(t.http)
				.post('/v1/admin/shops/01900000-0000-7000-8000-000000000009/adjustments')
				.set(fin.auth)
				.send({ direction: 'CREDIT', amountPaisa: 1_000, reason: 'Nobody' })
				.expect(404);
			const credit = await adjust(fin.auth, {
				direction: 'CREDIT',
				amountPaisa: 1_000,
				reason: 'Late delivery goodwill',
			}).expect(200);
			expect(credit.body.balancePaisa).toBe(before - 1_000);
			await adjust(fin.auth, {
				direction: 'CHARGE',
				amountPaisa: 400,
				reason: 'Missed bill fee',
			}).expect(200);
			expect(await payable()).toBe(before - 600);
			for (const txn of await t.prisma.ledgerTransaction.findMany({
				where: { kind: 'ADJUSTMENT' },
				include: { entries: true },
			})) {
				const sum = txn.entries.reduce(
					(a, e) => a + (e.direction === 'DEBIT' ? 1n : -1n) * e.amountPaisa,
					0n,
				);
				expect(sum).toBe(0n);
			}
			expect(await t.prisma.auditLog.count({ where: { action: 'shop.adjustment' } })).toBe(2);
		});

		it('adjustments: a retried request with the same Idempotency-Key is posted only once (no double credit)', async () => {
			await selfDelivered();
			await drain();
			const before = await payable();
			const fin = await loginAdmin(t, 'fin-replay@qareebgo.test', 'FINANCE');
			const body = { direction: 'CREDIT', amountPaisa: 2_500, reason: 'Complaint credit' };
			await adjust(fin.auth, body, 'adjust-retry-0000000001').expect(200);
			await adjust(fin.auth, body, 'adjust-retry-0000000001').expect(200);
			expect(await payable()).toBe(before - 2_500);
			expect(await t.prisma.ledgerTransaction.count({ where: { kind: 'ADJUSTMENT' } })).toBe(1);
		});

		it('bills: staff read one bill; generating bills is SUPER_ADMIN only and never duplicates', async () => {
			await selfDelivered();
			await drain();
			await t.app.get(MoneyService).generateBills(firstBillRun());
			const bill = await t.prisma.shopBill.findFirstOrThrow({ where: { shopId: m.shop.id } });
			const fin = await loginAdmin(t, 'fin-bill@qareebgo.test', 'FINANCE');
			const one = await request(t.http).get(`/v1/admin/bills/${bill.id}`).set(fin.auth).expect(200);
			expect(one.body.bill).toMatchObject({ id: bill.id, amountPaisa: Number(bill.amountPaisa) });
			await request(t.http)
				.get('/v1/admin/bills/01900000-0000-7000-8000-000000000009')
				.set(fin.auth)
				.expect(404);
			const ops = await loginAdmin(t, 'ops-bill@qareebgo.test', 'OPS');
			await request(t.http).get(`/v1/admin/bills/${bill.id}`).set(ops.auth).expect(403);
			await request(t.http).post('/v1/admin/finance/bills/generate').set(ops.auth).expect(403);
			const sup = await loginAdmin(t, 'super-bill@qareebgo.test', 'SUPER_ADMIN');
			const bills = () => t.prisma.shopBill.count();
			const n = await bills();
			const g1 = await request(t.http)
				.post('/v1/admin/finance/bills/generate')
				.set(sup.auth)
				.expect(200);
			const g2 = await request(t.http)
				.post('/v1/admin/finance/bills/generate')
				.set(sup.auth)
				.expect(200);
			expect(g2.body.created).toBe(0);
			expect(await bills()).toBe(n + g1.body.created);
		});

		it('reviews: staff hide and unhide a review; the public shop page follows; CATALOG cannot', async () => {
			const { order } = await riderDelivered();
			await request(t.http)
				.post(`/v1/orders/${order.id}/reviews`)
				.set(m.buyer.auth)
				.send({ shop: { stars: 1, comment: 'Rude' } })
				.expect(200);
			const review = await t.prisma.review.findFirstOrThrow({ where: { orderId: order.id } });
			const pub = async () =>
				(await request(t.http).get(`/v1/shops/${m.shop.id}/reviews`).expect(200)).body;
			expect((await pub()).items).toHaveLength(1);
			const cat = await loginAdmin(t, 'cat-review@qareebgo.test', 'CATALOG');
			await request(t.http)
				.post(`/v1/admin/reviews/${review.id}/hide`)
				.set(cat.auth)
				.send({ hidden: true })
				.expect(403);
			// Support staff of another district cannot hide it (T-03): 404, review stays visible.
			const elsewhere = await loginAdmin(t, 'sup-review-b@qareebgo.test', 'SUPPORT', [
				(await createDistrict(t.prisma, 'review-other')).id,
			]);
			await request(t.http)
				.post(`/v1/admin/reviews/${review.id}/hide`)
				.set(elsewhere.auth)
				.send({ hidden: true })
				.expect(404);
			expect((await t.prisma.review.findUniqueOrThrow({ where: { id: review.id } })).isHidden).toBe(
				false,
			);
			const support = await loginAdmin(t, 'sup-review@qareebgo.test', 'SUPPORT');
			await request(t.http)
				.post(`/v1/admin/reviews/${review.id}/hide`)
				.set(support.auth)
				.send({ hidden: true })
				.expect(200);
			expect((await pub()).items).toHaveLength(0);
			await request(t.http)
				.post(`/v1/admin/reviews/${review.id}/hide`)
				.set(support.auth)
				.send({ hidden: false })
				.expect(200);
			expect((await pub()).items).toHaveLength(1);
			expect(await t.prisma.auditLog.count({ where: { action: 'review.hide' } })).toBe(2);
		});

		it('tickets: staff open one complaint with its messages; CATALOG cannot; unknown is 404', async () => {
			const { order } = await riderDelivered();
			const opened = await request(t.http)
				.post(`/v1/orders/${order.id}/tickets`)
				.set(m.buyer.auth)
				.send({ category: 'MISSING_ITEM', message: 'One bottle missing' })
				.expect(201);
			const support = await loginAdmin(t, 'sup-ticket@qareebgo.test', 'SUPPORT');
			const one = await request(t.http)
				.get(`/v1/admin/tickets/${opened.body.id}`)
				.set(support.auth)
				.expect(200);
			expect(one.body).toMatchObject({ id: opened.body.id, category: 'MISSING_ITEM' });
			expect(JSON.stringify(one.body)).toContain('One bottle missing');
			const cat = await loginAdmin(t, 'cat-ticket@qareebgo.test', 'CATALOG');
			await request(t.http).get(`/v1/admin/tickets/${opened.body.id}`).set(cat.auth).expect(403);
			await request(t.http)
				.get('/v1/admin/tickets/01900000-0000-7000-8000-000000000009')
				.set(support.auth)
				.expect(404);
		});
	});
	describe('rider cash & strikes by staff (QA-M12)', () => {
		it('admin cash handover: OPS confirms once (idempotent); FINANCE cannot; unknown is 404', async () => {
			const { delivery, rider } = await riderDelivered(30_000);
			const cash = async () =>
				Number(
					(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } }))
						.cashInHandPaisa,
				);
			expect(await cash()).toBe(30_000);
			const fin = await loginAdmin(t, 'fin-cash@qareebgo.test', 'FINANCE');
			await request(t.http)
				.post(`/v1/admin/deliveries/${delivery.id}/cash-handover`)
				.set(fin.auth)
				.expect(403);
			// Staff of another district cannot confirm it (T-02): 404 and the rider still owes the cash.
			const other = await createDistrict(t.prisma, 'cash-other');
			const opsElsewhere = await loginAdmin(t, 'ops-cash-b@qareebgo.test', 'OPS', [other.id]);
			await request(t.http)
				.post(`/v1/admin/deliveries/${delivery.id}/cash-handover`)
				.set(opsElsewhere.auth)
				.expect(404);
			expect(await cash()).toBe(30_000);
			const ops = await loginAdmin(t, 'ops-cash@qareebgo.test', 'OPS');
			await request(t.http)
				.post(`/v1/admin/deliveries/${delivery.id}/cash-handover`)
				.set(ops.auth)
				.expect(204);
			expect(await cash()).toBe(0);
			await request(t.http)
				.post(`/v1/admin/deliveries/${delivery.id}/cash-handover`)
				.set(ops.auth)
				.expect(204);
			expect(await cash()).toBe(0);
			await request(t.http)
				.post('/v1/admin/deliveries/01900000-0000-7000-8000-000000000009/cash-handover')
				.set(ops.auth)
				.expect(404);
		});

		it('admin strikes: the third strike in 7 days suspends the rider (D-069); CATALOG cannot strike', async () => {
			const { rider } = await riderDelivered();
			const cat = await loginAdmin(t, 'cat-strike@qareebgo.test', 'CATALOG');
			await request(t.http)
				.post(`/v1/admin/riders/${rider.id}/strikes`)
				.set(cat.auth)
				.send({ reason: 'ADMIN' })
				.expect(403);
			const ops = await loginAdmin(t, 'ops-strike@qareebgo.test', 'OPS');
			const status = async () =>
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: rider.id } })).status;
			for (let i = 1; i <= 3; i++) {
				await request(t.http)
					.post(`/v1/admin/riders/${rider.id}/strikes`)
					.set(ops.auth)
					.send({ reason: 'ADMIN', note: `strike ${i}` })
					.expect(200);
				expect(await status()).toBe(i < 3 ? 'ACTIVE' : 'SUSPENDED');
			}
			expect(await t.prisma.riderStrike.count({ where: { riderId: rider.id } })).toBe(3);
		});
	});
});
