/* global __ENV, __VU */
/**
 * Order load test (docs/plan/15 §1 "50 concurrent orders"): 50 buyers each place orders at the same
 * time — checkout quote, then POST /orders. Pass: order placement p95 < 800 ms (01 §perf), < 1 % errors.
 * Default: every buyer orders from ONE shop (worst case, one shop's orders queue). SPREAD=1: each buyer
 * orders from a different nearby shop (the normal case).
 *
 * Needs buyers with a password and a saved address inside a live service area (BUYERS phones from
 * BUYER_FROM, password PASSWORD). Each buyer sends its own X-Forwarded-For, so run the API behind a
 * proxy setting (TRUST_PROXY_HOPS=1) as in production; otherwise one IP hits the per-IP limits.
 *
 *   docker run --rm -i -e API=http://host.docker.internal:4001/v1 grafana/k6:0.57.0 run - < infra/k6/orders.js
 *
 * Point it at a throw-away or staging database, never production (it creates real orders).
 */
import http from 'k6/http';
import { check, fail } from 'k6';

const API = __ENV.API || 'http://127.0.0.1:4000/v1';
const LAT = __ENV.LAT || '31.2700';
const LNG = __ENV.LNG || '72.3190';
const BUYERS = Number(__ENV.BUYERS || 50);
const BUYER_FROM = Number(__ENV.BUYER_FROM || 201); // +92300 0000201 …
const PASSWORD = __ENV.PASSWORD || 'Load-Test-Pass-2026';
const SPREAD = __ENV.SPREAD === '1';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const ip = (n) => `10.50.${Math.floor(n / 250)}.${(n % 250) + 1}`;

export const options = {
	setupTimeout: '180s',
	scenarios: {
		orders: { executor: 'per-vu-iterations', vus: BUYERS, iterations: 4, maxDuration: '5m' },
	},
	thresholds: {
		'http_req_duration{name:order}': ['p(95)<800'],
		'http_req_duration{name:quote}': ['p(95)<800'],
		http_req_failed: ['rate<0.01'],
		checks: ['rate>0.99'],
	},
};

export function setup() {
	const list = http.get(`${API}/products?lat=${LAT}&lng=${LNG}&limit=50&sort=nearest`);
	const items = list.status === 200 ? list.json('items') : [];
	if (!items.length) fail('no products near the test point');
	const shops = [];
	if (SPREAD) {
		const near = http.get(`${API}/shops?lat=${LAT}&lng=${LNG}`).json('items') || [];
		for (const s of near.slice(0, BUYERS)) {
			const own = http.get(`${API}/products?lat=${LAT}&lng=${LNG}&shopId=${s.id}&limit=20`);
			const ids = (own.json('items') || []).filter((p) => p.inStock).map((p) => p.id);
			if (ids.length) shops.push({ shopId: s.id, productIds: ids });
		}
	} else {
		const shopId = items[0].shop.id;
		shops.push({
			shopId,
			productIds: items.filter((p) => p.shop.id === shopId && p.inStock).map((p) => p.id),
		});
	}
	const buyers = [];
	for (let i = 0; i < BUYERS; i++) {
		const phone = `0300${String(BUYER_FROM + i).padStart(7, '0')}`;
		const headers = { ...JSON_HEADERS, 'X-Forwarded-For': ip(i) };
		const login = http.post(`${API}/auth/login`, JSON.stringify({ phone, password: PASSWORD }), {
			headers,
			tags: { name: 'login' },
		});
		if (login.status !== 200) fail(`login ${i}: ${login.status}`);
		const auth = { ...headers, Authorization: `Bearer ${login.json('tokens.accessToken')}` };
		const addresses = http.get(`${API}/me/addresses`, {
			headers: auth,
			tags: { name: 'addresses' },
		});
		const addressId = addresses.json('items.0.id') || addresses.json('0.id');
		if (!addressId) fail(`buyer ${i} has no address`);
		buyers.push({ auth, addressId });
	}
	return { shops, buyers };
}

export default function (data) {
	const b = data.buyers[(__VU - 1) % data.buyers.length];
	const shop = data.shops[(__VU - 1) % data.shops.length];
	const productId = shop.productIds[Math.floor(Math.random() * shop.productIds.length)];
	const quote = http.post(
		`${API}/checkout/quote`,
		JSON.stringify({
			shopId: shop.shopId,
			items: [{ productId, quantity: 1 + Math.floor(Math.random() * 3) }],
			addressId: b.addressId,
		}),
		{ headers: b.auth, tags: { name: 'quote' } },
	);
	if (!check(quote, { 'quote 200': (r) => r.status === 200 })) return;
	const key = `k6-order-${__VU}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
	const order = http.post(
		`${API}/orders`,
		JSON.stringify({ quoteId: quote.json('quoteId'), paymentMethod: 'COD' }),
		{ headers: { ...b.auth, 'Idempotency-Key': key }, tags: { name: 'order' } },
	);
	check(order, { 'order 201': (r) => r.status === 201 });
}
