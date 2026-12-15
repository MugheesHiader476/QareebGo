/* global __ENV */
/**
 * Rider location load test (docs/plan/15 §1 "300 riders pinging"): 300 online riders each send a
 * location batch every 10 s (≈ 30 requests/second) for 2 minutes. Pass: p95 < 800 ms, < 1 % errors.
 *
 * Needs ACTIVE riders with a password (phones +92301 0000001 … RIDER_FROM, PASSWORD). Each rider sends
 * its own X-Forwarded-For, so run the API with TRUST_PROXY_HOPS=1 as in production.
 *
 *   docker run --rm -i -e API=http://host.docker.internal:4001/v1 grafana/k6:0.57.0 run - < infra/k6/riders.js
 *
 * Point it at a throw-away or staging database, never production.
 */
import http from 'k6/http';
import { check, fail } from 'k6';
import exec from 'k6/execution';

const API = __ENV.API || 'http://127.0.0.1:4000/v1';
const LAT = Number(__ENV.LAT || 31.27);
const LNG = Number(__ENV.LNG || 72.319);
const RIDERS = Number(__ENV.RIDERS || 300);
const RIDER_FROM = Number(__ENV.RIDER_FROM || 1);
const PASSWORD = __ENV.PASSWORD || 'Load-Test-Pass-2026';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const ip = (n) => `10.70.${Math.floor(n / 250)}.${(n % 250) + 1}`;

export const options = {
	setupTimeout: '300s',
	scenarios: {
		pings: {
			executor: 'constant-arrival-rate',
			rate: RIDERS / 10,
			timeUnit: '1s',
			duration: __ENV.DURATION || '2m',
			preAllocatedVUs: 50,
			maxVUs: 200,
		},
	},
	thresholds: {
		'http_req_duration{name:location}': ['p(95)<800'],
		http_req_failed: ['rate<0.01'],
	},
};

export function setup() {
	const riders = [];
	for (let i = 0; i < RIDERS; i++) {
		const phone = `0301${String(RIDER_FROM + i).padStart(7, '0')}`;
		const headers = { ...JSON_HEADERS, 'X-Forwarded-For': ip(i) };
		const login = http.post(`${API}/auth/login`, JSON.stringify({ phone, password: PASSWORD }), {
			headers,
			tags: { name: 'login' },
		});
		if (login.status !== 200) fail(`rider login ${i}: ${login.status}`);
		const auth = { ...headers, Authorization: `Bearer ${login.json('tokens.accessToken')}` };
		const online = http.post(`${API}/rider/availability`, JSON.stringify({ online: true }), {
			headers: auth,
			tags: { name: 'online' },
		});
		if (online.status !== 204) fail(`rider online ${i}: ${online.status}`);
		riders.push(auth);
	}
	return { riders };
}

export default function (data) {
	const n = exec.scenario.iterationInTest;
	const auth = data.riders[n % data.riders.length];
	const now = Date.now();
	const points = [0, 1, 2].map((k) => ({
		lat: LAT + (Math.random() - 0.5) * 0.04,
		lng: LNG + (Math.random() - 0.5) * 0.04,
		accuracyM: 8,
		at: new Date(now - (2 - k) * 3000).toISOString(),
	}));
	const res = http.post(`${API}/rider/location`, JSON.stringify({ points }), {
		headers: auth,
		tags: { name: 'location' },
	});
	check(res, { 'location 200': (r) => r.status === 200 });
}
