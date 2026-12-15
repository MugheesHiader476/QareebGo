/**
 * District-limited staff sweep (test plan P2.4, 05 §3). A staff member with every permission but limited to
 * district B calls every staff route with the ids of real records in district A (order, delivery, rider,
 * bill, complaint, review, chat report, shop, product, application), with valid bodies so validation
 * cannot hide a missing check:
 *   1. no call on an A record succeeds (2xx);
 *   2. no response contains A's data (leak oracle: order number, shop name, rider name, buyer number, address);
 *   3. nothing in the database changes during the sweep (side-effect oracle).
 * Global records (categories, keywords, master catalog, delivery prices, settings, accounts) are not district
 * data and are left out; their permission checks are in authz-matrix.test.ts.
 */
import { nextBillRun } from '@qareebgo/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { MoneyService } from '../src/money/money.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { uploadPhoto } from './helpers/files.js';
import { BUYER_POINT, SHOP_POINT, setupMarket } from './helpers/market.js';
import { discoverRoutes } from './helpers/routes.js';

const NEAR = { lat: 31.5255, lng: 74.35 };
const GLOBAL =
	/\/admin\/(categories|category-keywords|keyword-candidates|master-products|fee-rules|users|audit-logs|me$|auth\/|finance\/bills\/generate|finance\/reconciliation|kpi\/refresh)/;
const MAIN_NOT_FOUND =
	/^(ALERT|BILL|DELIVERY|ORDER|PRODUCT|REPORT|REVIEW|RIDER|SHOP|TICKET|VERIFICATION|PHOTO)_NOT_FOUND$/;
const TABLES = [
	'orders',
	'order_events',
	'deliveries',
	'rider_profiles',
	'rider_strikes',
	'ledger_transactions',
	'ledger_entries',
	'shop_bills',
	'tickets',
	'ticket_messages',
	'reviews',
	'order_messages',
	'order_message_reports',
	'products',
	'shops',
	'verification_requests',
	'staff_alerts',
];

describe('district-limited staff see and change nothing outside their districts', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
	});
	afterAll(async () => t.close());

	const snapshot = async () => {
		const out: Record<string, string> = {};
		for (const table of TABLES) {
			const [row] = await t.prisma.$queryRaw<{ h: string | null; n: bigint }[]>(
				Prisma.sql`SELECT md5(string_agg(x::text, '|' ORDER BY x::text)) AS h, count(*) AS n FROM ${Prisma.raw(table)} x`,
			);
			out[table] = `${row?.n}:${row?.h}`;
		}
		return out;
	};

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

	it('every staff route refuses district A records to staff of district B', async () => {
		// ── District A: a rider-delivered order with cash, a review, a complaint, a chat report, a bill ──
		const m = await setupMarket(t);
		const oil = await m.product('cooking-oil', { pricePaisa: 50_000n });
		const packed = async (key: string) => {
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
				.set('Idempotency-Key', `district-${key}-000000000`)
				.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
				.expect(201);
			await request(t.http)
				.post(`/v1/shop/orders/${o.body.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 10 })
				.expect(200);
			await request(t.http)
				.post(`/v1/shop/orders/${o.body.id}/ready`)
				.set(m.owner.auth)
				.expect(200);
			return o.body as { id: string; orderNo: string };
		};

		const r = await loginAs(t, '03002220001', 'RIDER');
		const rider = await t.prisma.riderProfile.create({
			data: {
				userId: r.userId,
				districtId: m.district.id,
				vehicleClass: 'BIKE',
				vehicleNumber: 'LEB-1',
				status: 'ACTIVE',
			},
		});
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
		const order = await packed('a');
		await request(t.http)
			.post(`/v1/shop/orders/${order.id}/request-rider`)
			.set(m.owner.auth)
			.send({ sizeClass: 'M', cashToCollectPaisa: 30_000 })
			.expect(200);
		const delivery = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: order.id } });
		await request(t.http)
			.post(`/v1/deliveries/${delivery.id}/accept`)
			.set(r.auth)
			.set('Idempotency-Key', `accept-${delivery.id}`)
			.expect(200);
		const pickupCode = (await request(t.http).get(`/v1/shop/orders/${order.id}`).set(m.owner.auth))
			.body.delivery.pickupCode;
		await request(t.http)
			.post(`/v1/deliveries/${delivery.id}/pickup`)
			.set(r.auth)
			.send({ code: pickupCode, photoFileId: await uploadPhoto(t, r.auth, 'PROOF'), ...SHOP_POINT })
			.expect(200);
		const buyerCode = (await request(t.http).get(`/v1/orders/${order.id}`).set(m.buyer.auth)).body
			.deliveryCode;
		await request(t.http)
			.post(`/v1/deliveries/${delivery.id}/deliver`)
			.set(r.auth)
			.send({
				code: buyerCode,
				photoFileId: await uploadPhoto(t, r.auth, 'PROOF'),
				cashCollectedPaisa: 30_000,
				...BUYER_POINT,
			})
			.expect(200);
		await request(t.http)
			.post(`/v1/orders/${order.id}/reviews`)
			.set(m.buyer.auth)
			.send({ shop: { stars: 5 } })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const review = await t.prisma.review.findFirstOrThrow({ where: { orderId: order.id } });
		const ticket = await request(t.http)
			.post(`/v1/orders/${order.id}/tickets`)
			.set(m.buyer.auth)
			.send({
				category: 'MISSING_ITEM',
				message: 'One oil bottle was missing',
				photoFileId: await uploadPhoto(t, m.buyer.auth, 'TICKET'),
			})
			.expect(201);
		const ticketMsg = await t.prisma.ticketMessage.findFirstOrThrow({
			where: { ticketId: ticket.body.id },
		});

		const chatOrder = await packed('b');
		const msg = await request(t.http)
			.post(`/v1/shop/orders/${chatOrder.id}/messages`)
			.set(m.owner.auth)
			.send({ message: 'Send the money first' })
			.expect(200);
		await request(t.http)
			.post(`/v1/orders/${chatOrder.id}/messages/${msg.body.items[0].id}/report`)
			.set(m.buyer.auth)
			.send({ reason: 'SCAM' })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const report = await t.prisma.orderMessageReport.findFirstOrThrow();

		await drain();
		await t.app.get(MoneyService).generateBills(nextBillRun(new Date()));
		const bill = await t.prisma.shopBill.findFirstOrThrow({ where: { shopId: m.shop.id } });
		await request(t.http)
			.post(`/v1/shop/bills/${bill.id}/pay`)
			.set(m.owner.auth)
			.send({
				method: 'EASYPAISA',
				referenceNo: 'EP7777',
				proofFileId: await uploadPhoto(t, m.owner.auth, 'DEPOSIT_PROOF'),
			})
			.expect(200);
		const pending = await m.product('rice', { pricePaisa: 30_000n });
		await t.prisma.product.update({
			where: { id: pending.id },
			data: { status: 'PENDING_REVIEW' },
		});
		const application = await t.prisma.verificationRequest.create({
			data: {
				subjectType: 'RIDER',
				subjectId: rider.id,
				userId: r.userId,
				status: 'SUBMITTED',
				submittedAt: new Date(),
			},
		});
		const alert = await t.prisma.staffAlert.create({
			data: {
				kind: 'ORDER_STUCK',
				dedupeKey: `order:${order.id}`,
				orderId: order.id,
				districtId: (await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } }))
					.districtId,
			},
		});
		const shopName = (await t.prisma.shop.findUniqueOrThrow({ where: { id: m.shop.id } })).name;

		// ── Staff of district B with every permission ──
		const b = await createDistrict(t.prisma, 'district-b');
		const staff = await loginAdmin(t, 'district-b@qareebgo.test', 'SUPER_ADMIN', [b.id]);

		const idFor = (path: string, param: string): string => {
			if (param === 'messageId') return ticketMsg.id;
			if (param === 'documentId') return '01900000-0000-7000-8000-0000000000d1';
			const rules: [RegExp, string][] = [
				[/\/admin\/alerts\/:id/, alert.id],
				[/\/admin\/orders\/:id/, order.id],
				[/\/admin\/deliveries\/:id/, delivery.id],
				[/\/admin\/riders\/:id/, rider.id],
				[/\/admin\/bills\/:id/, bill.id],
				[/\/admin\/tickets\/:id/, ticket.body.id as string],
				[/\/admin\/reviews\/:id/, review.id],
				[/\/admin\/chat-reports\/:id/, report.id],
				[/\/admin\/shops\/:id/, m.shop.id],
				[/\/admin\/products\/:id/, pending.id],
				[/\/admin\/verifications\/:id/, application.id],
			];
			const hit = rules.find(([re]) => re.test(path));
			if (!hit) throw new Error(`no district A id for ${path}`);
			return hit[1];
		};
		const bodies: [RegExp, object][] = [
			[/orders\/:id\/cancel$/, { reasonCode: 'STAFF', note: 'district sweep' }],
			[/orders\/:id\/chat-lock$/, { locked: true }],
			[/deliveries\/:id\/assign$/, { riderId: rider.id, reason: 'district sweep' }],
			[/deliveries\/:id\/redispatch$/, { reason: 'district sweep' }],
			[/riders\/:id$/, { status: 'SUSPENDED', reason: 'district sweep' }],
			[/riders\/:id\/strikes$/, { reason: 'ADMIN', note: 'district sweep' }],
			[/bills\/:id\/confirm$/, { amountPaisa: 100 }],
			[/bills\/:id\/(reject-payment|waive)$/, { reason: 'district sweep' }],
			[
				/shops\/:id\/adjustments$/,
				{ direction: 'CREDIT', amountPaisa: 100, reason: 'district sweep' },
			],
			[/shops\/:id\/auto-accept\/off$/, { reason: 'district sweep' }],
			[/shops\/:id\/status$/, { status: 'SUSPENDED', reason: 'district sweep' }],
			[/tickets\/:id\/messages$/, { message: 'district sweep' }],
			[
				/tickets\/:id\/resolve$/,
				{ outcome: 'RESOLVED', resolution: 'district sweep', shopCreditPaisa: 100 },
			],
			[/reviews\/:id\/hide$/, { hidden: true }],
			[/chat-reports\/:id\/resolve$/, { action: 'LOCK_CHAT' }],
			[/products\/:id\/reject$/, { note: 'district sweep' }],
			[/products\/:id\/recategorise$/, { categoryId: m.ids.get('rice') }],
			[/verifications\/:id\/approve$/, { checklist: {} }],
			[/verifications\/:id\/reject$/, { reasonCode: 'OTHER', reason: 'district sweep' }],
			[/verifications\/:id\/needs-info$/, { items: ['district sweep'] }],
		];
		const markers = [
			order.orderNo,
			chatOrder.orderNo,
			shopName,
			'Bilal Rider',
			'3001110002',
			'Near Jamia Masjid',
		];

		const routes = discoverRoutes(t).filter((x) => x.auth === 'admin' && !GLOBAL.test(x.path));
		expect(routes.length).toBeGreaterThan(40);
		const before = await snapshot();
		const findings: string[] = [];
		let n = 0;
		for (const route of routes) {
			const url = route.path.replace(/:(\w+)/g, (_s, p: string) => idFor(route.path, p));
			const body = bodies.find(([re]) => re.test(route.path))?.[1] ?? {};
			const verb = route.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
			const res = await request(t.http)
				[verb](url)
				.set(staff.auth)
				.set('Idempotency-Key', `district-sweep-${String(n++).padStart(8, '0')}`)
				.send(body);
			const hasId = /:\w+/.test(route.path);
			// The 404 must be about the district A record itself, not a missing photo or document.
			if (hasId && res.status === 404 && !MAIN_NOT_FOUND.test(String(res.body?.error?.code)))
				findings.push(`UNPROVEN ${route.method} ${route.path}: ${String(res.body?.error?.code)}`);
			if (hasId && res.status < 300)
				findings.push(`ALLOWED ${route.method} ${route.path} → ${res.status}`);
			if (res.status >= 500) findings.push(`5xx ${route.method} ${route.path} → ${res.status}`);
			const text = JSON.stringify(res.body ?? '') + (res.text ?? '');
			const leaked = markers.filter((mk) => text.includes(mk));
			if (leaked.length)
				findings.push(`LEAK ${route.method} ${route.path}: ${leaked.length} marker(s)`);
		}
		const after = await snapshot();
		const changed = TABLES.filter((x) => before[x] !== after[x]);
		expect({ findings, changed }).toEqual({ findings: [], changed: [] });

		// Control: the photo routes answer PHOTO_NOT_FOUND for any miss, so prove the photos exist and an
		// all-district staff member sees them — district B's 404 above is the scope, not a missing file.
		const everywhere = await loginAdmin(t, 'all-districts@qareebgo.test', 'SUPER_ADMIN');
		for (const url of [
			`/v1/admin/bills/${bill.id}/proof`,
			`/v1/admin/tickets/${ticket.body.id}/messages/${ticketMsg.id}/photo`,
		])
			await request(t.http).get(url).set(everywhere.auth).expect(200);

		// A district filter in the query narrows the staff member's scope, never widens it (T-05):
		// asking for district A is 404, like any record that is not yours.
		const range = 'from=2020-01-01&to=2099-12-31';
		const filtered = [
			'/v1/admin/orders',
			'/v1/admin/orders/counts',
			'/v1/admin/riders',
			'/v1/admin/shops',
			'/v1/admin/bills',
			`/v1/admin/finance/report?${range}`,
			`/v1/admin/finance/report.csv?${range}`,
			'/v1/admin/verifications',
			'/v1/admin/verifications?subject=RIDER',
			'/v1/admin/kpi',
			'/v1/admin/kpi/shops',
			'/v1/admin/fee-rules',
		];
		const widened: string[] = [];
		for (const url of filtered) {
			const res = await request(t.http)
				.get(`${url}${url.includes('?') ? '&' : '?'}districtId=${m.district.id}`)
				.set(staff.auth);
			const text = JSON.stringify(res.body ?? '') + (res.text ?? '');
			if (res.status !== 404 || markers.some((mk) => text.includes(mk)))
				widened.push(`${res.status} ${url}`);
		}
		expect(widened).toEqual([]);
	});
});
