/**
 * Role & tenant isolation sweep over EVERY signed-in route (QA-M34, threat model TH-07/TH-08, O-8).
 * No route uses @RequireCap: account type and ownership are enforced in services. This test discovers
 * all routes from the running app (so new routes are covered automatically) and calls each one as every
 * account that is NOT entitled to it, using ids of resources that belong to someone else:
 *   1. no response to a wrong caller contains the owner's private data (leak oracle);
 *   2. no state-changing call by a wrong caller succeeds (2xx);
 *   3. nothing in the database changes during the whole sweep (side-effect oracle).
 * Bodies are empty ({}), so a 400 validation answer counts as "refused"; valid-body cross-tenant checks
 * for the id routes live next to each feature (expectNotYours).
 */
import { RequestMethod } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { Prisma } from '../src/generated/prisma/client.js';
import { writeFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_PERMISSIONS } from '../src/auth/decorators.js';
import { IS_PUBLIC } from '../src/auth/public.decorator.js';
import { API_PREFIX } from '../src/bootstrap.js';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { createShop } from './helpers/catalog.js';
import { resetDatabase } from './helpers/db.js';
import { setupMarket, SHOP_POINT } from './helpers/market.js';

type Route = { method: string; path: string; auth: 'public' | 'user' | 'admin' };
type Caller = {
	name: string;
	type: 'BUYER' | 'SHOP_OWNER' | 'RIDER';
	auth: Record<string, string>;
};

const TABLES = [
	'users',
	'addresses',
	'shops',
	'products',
	'orders',
	'order_items',
	'order_events',
	'deliveries',
	'delivery_offers',
	'rider_profiles',
	'rider_strikes',
	'ledger_transactions',
	'ledger_entries',
	'shop_bills',
	'tickets',
	'ticket_messages',
	'reviews',
	'order_messages',
	'files',
	'verification_requests',
];

function discover(t: TestApp): Route[] {
	const reflector = t.app.get(Reflector);
	const routes: Route[] = [];
	for (const w of [...t.app.get(ModulesContainer).values()].flatMap((mod) => [
		...mod.controllers.values(),
	])) {
		const cls = w.metatype as (new (...a: unknown[]) => unknown) | undefined;
		if (!cls) continue;
		const base = [Reflect.getMetadata(PATH_METADATA, cls)].flat()[0] ?? '';
		for (const name of Object.getOwnPropertyNames(cls.prototype)) {
			const h = (cls.prototype as Record<string, unknown>)[name];
			if (typeof h !== 'function' || Reflect.getMetadata(METHOD_METADATA, h) === undefined)
				continue;
			const method = String(RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number]);
			for (const p of [Reflect.getMetadata(PATH_METADATA, h) ?? ''].flat()) {
				const bare = ['', base, p].join('/').replace(/\/+/g, '/').replace(/\/$/, '');
				if (bare.startsWith('/health')) continue;
				const targets = [h, cls] as unknown as Parameters<Reflector['getAllAndOverride']>[1];
				const auth = reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)
					? 'public'
					: reflector.getAllAndOverride(ADMIN_PERMISSIONS, targets)
						? 'admin'
						: 'user';
				routes.push({ method, path: `/${API_PREFIX}${bare}`, auth });
			}
		}
	}
	return routes;
}

/** Which account type a route family belongs to (null = every signed-in user, own data only). */
const family = (path: string): Caller['type'] | null =>
	/^\/v1\/shop(\/|$)/.test(path)
		? 'SHOP_OWNER'
		: /^\/v1\/(rider|deliveries)(\/|$)/.test(path)
			? 'RIDER'
			: /^\/v1\/(checkout|orders|me\/addresses|tickets)(\/|$)/.test(path)
				? 'BUYER'
				: null;

describe('role & tenant isolation sweep (all signed-in routes)', () => {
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

	it('no wrong caller reads, changes or leaks another account’s data', async () => {
		// Owner set A: a shop with a product, a buyer with an address and an order, a rider assigned to it.
		const m = await setupMarket(t);
		const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 10 });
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
			.set('Idempotency-Key', 'iso-sweep-order-000001')
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		await request(t.http)
			.post(`/v1/shop/orders/${o.body.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 15 })
			.expect(200);
		await request(t.http).post(`/v1/shop/orders/${o.body.id}/ready`).set(m.owner.auth).expect(200);
		const riderA = await loginAs(t, '03002220031', 'RIDER');
		await t.prisma.riderProfile
			.update({ where: { userId: riderA.userId }, data: {} })
			.catch(async () =>
				t.prisma.riderProfile.create({
					data: {
						userId: riderA.userId,
						districtId: m.district.id,
						vehicleClass: 'BIKE',
						vehicleNumber: 'LEB-1',
						status: 'ACTIVE',
					},
				}),
			);
		await request(t.http)
			.post('/v1/rider/availability')
			.set(riderA.auth)
			.send({ online: true })
			.expect(204);
		await request(t.http)
			.post('/v1/rider/location')
			.set(riderA.auth)
			.send({ points: [{ ...SHOP_POINT, at: new Date().toISOString() }] })
			.expect(200);
		await request(t.http)
			.post(`/v1/shop/orders/${o.body.id}/request-rider`)
			.set(m.owner.auth)
			.send({ sizeClass: 'M' })
			.expect(200);
		const delivery = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.body.id } });
		await request(t.http)
			.post(`/v1/deliveries/${delivery.id}/accept`)
			.set(riderA.auth)
			.set('Idempotency-Key', `accept-${delivery.id}`)
			.send({})
			.expect(200);

		// Set B: unrelated accounts of every type (shop B is real and approved).
		const buyerB = await loginAs(t, '03001110003', 'BUYER');
		const ownerB = await loginAs(t, '03001110004', 'SHOP_OWNER');
		await createShop(t.prisma, ownerB.userId, m.district.id);
		const riderB = await loginAs(t, '03002220032', 'RIDER');

		const all: Caller[] = [
			{ name: 'buyerA', type: 'BUYER', auth: m.buyer.auth },
			{ name: 'ownerA', type: 'SHOP_OWNER', auth: m.owner.auth },
			{ name: 'riderA', type: 'RIDER', auth: riderA.auth },
			{ name: 'buyerB', type: 'BUYER', auth: buyerB.auth },
			{ name: 'ownerB', type: 'SHOP_OWNER', auth: ownerB.auth },
			{ name: 'riderB', type: 'RIDER', auth: riderB.auth },
		];
		const ownerOf: Record<Caller['type'], string> = {
			BUYER: 'buyerA',
			SHOP_OWNER: 'ownerA',
			RIDER: 'riderA',
		};
		const idFor = (path: string, param: string) => {
			if (param !== 'id') return '01900000-0000-7000-8000-000000000001';
			if (/\/(orders|shop\/orders)\/:id/.test(path)) return o.body.id as string;
			if (/\/(deliveries|rider\/jobs)\/:id/.test(path)) return delivery.id;
			if (/\/me\/addresses\/:id/.test(path)) return m.addressId;
			if (/\/shop\/products\/:id/.test(path)) return oil.id;
			return '01900000-0000-7000-8000-000000000002';
		};
		const markers = [o.body.orderNo as string, m.addressId, 'Near Jamia Masjid', '3001110002'];

		// Extra fixtures for the valid-body checks (created BEFORE the snapshot).
		const msg = await request(t.http)
			.post(`/v1/orders/${o.body.id}/messages`)
			.set(m.buyer.auth)
			.send({ message: 'Is it packed?' })
			.expect(200);
		const msgId = msg.body.items[0].id as string;
		const q2 = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 1 }],
				addressId: m.addressId,
			})
			.expect(200);

		const routes = discover(t);
		expect(routes.length).toBeGreaterThan(150);
		const before = await snapshot();
		const findings: string[] = [];
		let calls = 0;
		const byStatus: Record<string, number> = {};
		const detail: string[] = [];
		for (const r of routes.filter((x) => x.auth !== 'public')) {
			const hasId = /:\w+/.test(r.path);
			const fam = family(r.path);
			const url = r.path.replace(/:(\w+)/g, (_s, p: string) => idFor(r.path, p));
			let callers: Caller[];
			if (r.auth === 'admin')
				callers = all.slice(0, 3); // app tokens on staff routes
			else if (hasId && fam) callers = all.filter((c) => c.name !== ownerOf[fam]);
			else if (fam)
				callers = all.filter((c) => c.type !== fam); // wrong account type only
			else continue; // own-data routes (/me, /notifications, /files …): every account acts on itself
			for (const c of callers) {
				const verb = r.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
				const res = await request(t.http)
					[verb](url)
					.set(c.auth)
					.set('Idempotency-Key', `iso-sweep-call-${String(calls).padStart(8, '0')}`)
					.send({});
				calls++;
				byStatus[res.status] = (byStatus[res.status] ?? 0) + 1;
				if (res.status === 200 || res.status === 400)
					detail.push(`${res.status} ${r.method} ${r.path} as ${c.name}`);
				const text = JSON.stringify(res.body ?? '');
				const leaked = markers.filter((mk) => text.includes(mk));
				if (leaked.length)
					findings.push(
						`LEAK ${r.method} ${r.path} as ${c.name} (${res.status}): ${leaked.join(', ')}`,
					);
				if (
					res.status >= 200 &&
					res.status < 300 &&
					(r.method !== 'GET' || hasId || r.auth === 'admin')
				)
					findings.push(`ALLOWED ${r.method} ${r.path} as ${c.name} → ${res.status}`);
			}
		}
		// Valid bodies from the wrong account (the empty-body sweep above can stop at validation).
		const fileId = '01900000-0000-7000-8000-0000000000f1';
		const valid: [string, string, object, Caller[]][] = [
			['patch', '/v1/shop', { isOpen: false }, [all[0], all[2]] as Caller[]],
			[
				'post',
				'/v1/shop/products',
				{ name: 'Fake Oil', categoryId: m.ids.get('cooking-oil'), pricePaisa: 60_000 },
				[all[0], all[2]] as Caller[],
			],
			[
				'post',
				'/v1/shop/products/bulk-stock',
				{ items: [{ id: oil.id, inStock: false }] },
				[all[0], all[2], all[4]] as Caller[],
			],
			[
				'patch',
				'/v1/shop/onboarding',
				{
					cnic: '35202-1234567-3',
					fullNameOnCnic: 'X Y',
					dateOfBirth: '1990-05-10',
					hours: [{ weekday: 1, opensAt: '09:00', closesAt: '21:00' }],
				},
				[all[0], all[2]] as Caller[],
			],
			[
				'put',
				'/v1/shop/onboarding/documents',
				{ docType: 'SHOP_FRONT', fileId },
				[all[0], all[2]] as Caller[],
			],
			[
				'patch',
				'/v1/rider/onboarding',
				{
					vehicleNumber: 'leb-4321',
					cnic: '35202-1234567-3',
					fullNameOnCnic: 'X Y',
					dateOfBirth: '1995-04-01',
					emergencyContactName: 'Bilal',
					emergencyContactPhone: '03009998888',
				},
				[all[0], all[1]] as Caller[],
			],
			[
				'put',
				'/v1/rider/onboarding/documents',
				{ docType: 'CNIC_FRONT', fileId },
				[all[0], all[1]] as Caller[],
			],
			['post', '/v1/rider/availability', { online: true }, [all[0], all[1]] as Caller[]],
			[
				'post',
				'/v1/rider/location',
				{ points: [{ ...SHOP_POINT, at: new Date().toISOString() }] },
				[all[0], all[1]] as Caller[],
			],
			[
				'post',
				'/v1/orders',
				{ quoteId: q2.body.quoteId, paymentMethod: 'COD' },
				[all[1], all[2]] as Caller[],
			],
			[
				'post',
				`/v1/shop/orders/${o.body.id}/messages/${msgId}/report`,
				{ reason: 'SPAM' },
				[all[4]] as Caller[],
			],
		];
		for (const [verb, url, body, who] of valid)
			for (const c of who) {
				const res = await request(t.http)
					[verb as 'post'](url)
					.set(c.auth)
					.set('Idempotency-Key', `iso-sweep-valid-${String(calls++).padStart(8, '0')}`)
					.send(body);
				byStatus[`valid:${res.status}`] = (byStatus[`valid:${res.status}`] ?? 0) + 1;
				detail.push(`valid ${res.status} ${verb.toUpperCase()} ${url} as ${c.name}`);
				const owned = verb === 'post' && url.endsWith('bulk-stock') && c.name === 'ownerB';
				if (res.status >= 200 && res.status < 300 && !owned)
					findings.push(
						`ALLOWED (valid body) ${verb.toUpperCase()} ${url} as ${c.name} → ${res.status}`,
					);
			}
		const after = await snapshot();
		const changed = TABLES.filter((tb) => before[tb] !== after[tb]);
		expect({ findings, changed }).toEqual({ findings: [], changed: [] });
		expect(calls).toBeGreaterThan(300);
		if (process.env.QA_SWEEP_STATS)
			writeFileSync(
				process.env.QA_SWEEP_STATS,
				JSON.stringify({ routes: routes.length, calls, byStatus, detail }, null, 1),
			);

		// Controls: the oracles can fail. The owner sees the markers, and a legitimate change shows up.
		const own = await request(t.http).get(`/v1/orders/${o.body.id}`).set(m.buyer.auth).expect(200);
		expect(markers.filter((mk) => JSON.stringify(own.body).includes(mk)).length).toBeGreaterThan(0);
		await request(t.http)
			.post('/v1/me/addresses')
			.set(buyerB.auth)
			.send({ landmarkText: 'Control', areaName: 'Ward 1', lat: 31.53, lng: 74.35 })
			.expect(201);
		expect((await snapshot()).addresses).not.toBe(after.addresses);
	}, 180_000);
});
