/* global __ENV */
/**
 * Browse load test (docs/plan/15 §1 "browse mix 100 rps"): the public buyer endpoints at a steady
 * 100 requests/second for 2 minutes. Pass: p95 < 800 ms and < 1 % errors (14 §8 alert levels).
 *
 *   docker run --rm -i --network host -e API=http://127.0.0.1:4000/v1 grafana/k6:0.57.0 run - < infra/k6/browse.js
 *
 * Search is rate-limited per IP (120/min, 13 §2), so this mix keeps search below that from one IP.
 * Point it at STAGING, never production.
 */
import http from 'k6/http';
import { check } from 'k6';

const API = __ENV.API || 'http://127.0.0.1:4000/v1';
// Jhang (launch district) — must be inside a live service area of the target environment.
const LAT = __ENV.LAT || '31.2700';
const LNG = __ENV.LNG || '72.3190';

export const options = {
	scenarios: {
		browse: {
			executor: 'constant-arrival-rate',
			rate: Number(__ENV.RPS || 100),
			timeUnit: '1s',
			duration: __ENV.DURATION || '2m',
			preAllocatedVUs: 60,
			maxVUs: 200,
		},
	},
	thresholds: {
		http_req_duration: ['p(95)<800'],
		http_req_failed: ['rate<0.01'],
	},
};

let productIds = [];

export function setup() {
	const res = http.get(`${API}/products?lat=${LAT}&lng=${LNG}&limit=20&sort=nearest`);
	const items = res.status === 200 ? res.json('items') : [];
	return { productIds: (items || []).map((p) => p.id) };
}

export default function (data) {
	productIds = data.productIds;
	const r = Math.random();
	let res;
	if (r < 0.4) res = http.get(`${API}/home?lat=${LAT}&lng=${LNG}`, { tags: { name: 'home' } });
	else if (r < 0.8)
		res = http.get(`${API}/products?lat=${LAT}&lng=${LNG}&limit=20&sort=nearest`, {
			tags: { name: 'products' },
		});
	else if (r < 0.98 && productIds.length)
		res = http.get(
			`${API}/products/${productIds[Math.floor(Math.random() * productIds.length)]}?lat=${LAT}&lng=${LNG}`,
			{
				tags: { name: 'product' },
			},
		);
	else res = http.get(`${API}/categories`, { tags: { name: 'categories' } });
	check(res, { 'status 200': (x) => x.status === 200 });
}
