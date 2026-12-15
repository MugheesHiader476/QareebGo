/* global __ENV, __VU */
/**
 * Live-socket load test (docs/plan/15 §1 "3k sockets"): 3,000 signed-in Socket.IO connections on `/rt`
 * held open for HOLD seconds (Engine.IO v4 over a raw WebSocket: open → `40/rt,{token}` → joined).
 * Pass: ≥ 99 % of sockets join, join time p95 < 800 ms. RAMP=30 opens them over 30 s (normal reconnects);
 * the default opens all at once (a stampede after a restart).
 *
 * Uses the load-test riders (+92301 0000001 …, PASSWORD) for tokens; several sockets share a token, as
 * phones of one account would. Run the API with TRUST_PROXY_HOPS=1 (each login sends its own
 * X-Forwarded-For).
 *
 *   docker run --rm -i -e WS=ws://host.docker.internal:4001 -e API=http://host.docker.internal:4001/v1 \
 *     grafana/k6:0.57.0 run - < infra/k6/sockets.js
 *
 * Point it at a throw-away or staging server, never production.
 */
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { setTimeout } from 'k6/timers';
import { WebSocket } from 'k6/experimental/websockets';

const API = __ENV.API || 'http://127.0.0.1:4000/v1';
const WS = __ENV.WS || 'ws://127.0.0.1:4000';
const SOCKETS = Number(__ENV.SOCKETS || 3000);
const VUS = Number(__ENV.VUS || 100);
const HOLD = Number(__ENV.HOLD || 60);
/** Open the sockets spread over RAMP seconds (phones reconnecting); 0 = all at once (stampede). */
const RAMP = Number(__ENV.RAMP || 0);
const ACCOUNTS = Number(__ENV.ACCOUNTS || 300);
const PASSWORD = __ENV.PASSWORD || 'Load-Test-Pass-2026';

const joined = new Counter('rt_joined');
const refused = new Counter('rt_refused');
const joinTime = new Trend('rt_join_ms', true);

export const options = {
	setupTimeout: '300s',
	scenarios: {
		sockets: {
			executor: 'per-vu-iterations',
			vus: VUS,
			iterations: 1,
			maxDuration: `${HOLD + RAMP + 120}s`,
		},
	},
	thresholds: {
		rt_join_ms: ['p(95)<800'],
		rt_joined: [`count>=${Math.floor(SOCKETS * 0.99)}`],
		rt_refused: ['count==0'],
	},
};

export function setup() {
	const tokens = [];
	for (let i = 0; i < ACCOUNTS; i++) {
		const login = http.post(
			`${API}/auth/login`,
			JSON.stringify({ phone: `0301${String(i + 1).padStart(7, '0')}`, password: PASSWORD }),
			{
				headers: {
					'Content-Type': 'application/json',
					'X-Forwarded-For': `10.80.${Math.floor(i / 250)}.${(i % 250) + 1}`,
				},
			},
		);
		if (login.status !== 200) fail(`login ${i}: ${login.status}`);
		tokens.push(login.json('tokens.accessToken'));
	}
	return { tokens };
}

function openSocket(token) {
	const started = Date.now();
	const ws = new WebSocket(`${WS}/socket.io/?EIO=4&transport=websocket`);
	ws.addEventListener('message', (e) => {
		const msg = String(e.data);
		if (msg.startsWith('0{')) ws.send(`40/rt,${JSON.stringify({ token })}`);
		else if (msg.startsWith('40/rt')) {
			joined.add(1);
			joinTime.add(Date.now() - started);
		} else if (msg.startsWith('44/rt')) refused.add(1);
		else if (msg === '2') ws.send('3'); // Engine.IO ping → pong
	});
	setTimeout(() => ws.close(), HOLD * 1000);
}

export default function (data) {
	const perVu = Math.ceil(SOCKETS / VUS);
	for (let k = 0; k < perVu; k++) {
		const n = (__VU - 1) * perVu + k;
		if (n >= SOCKETS) break;
		const token = data.tokens[n % data.tokens.length];
		if (RAMP) setTimeout(() => openSocket(token), Math.random() * RAMP * 1000);
		else openSocket(token);
	}
	check(perVu, { 'sockets opened': (x) => x > 0 });
}
