/**
 * Generated authorization matrix (test plan P2.2 + P2.3, 05 §3). Routes are discovered from the running app,
 * so a new route is checked without editing this file:
 *   - anonymous: every non-public route answers 401 without a token and with a malformed one;
 *   - staff: every admin route × every staff role answers 403 exactly when the role lacks a permission the
 *     route needs (ROLE_PERMISSIONS), and is let through (not 401/403) when it has them;
 *   - nothing answers 5xx to an empty or random-id request.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '../src/admin/permissions.js';
import type { AdminRole } from '../src/generated/prisma/enums.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { discoverRoutes, type Route } from './helpers/routes.js';

const RANDOM_ID = '01900000-0000-7000-8000-00000000abcd';
const ROLES: AdminRole[] = ['SUPER_ADMIN', 'OPS', 'FINANCE', 'CATALOG', 'SUPPORT'];

type Verb = 'get' | 'post' | 'patch' | 'put' | 'delete';
const call = (t: TestApp, r: Route, headers: Record<string, string>, n: number) =>
	request(t.http)
		[r.method.toLowerCase() as Verb](r.path.replace(/:\w+/g, RANDOM_ID))
		.set(headers)
		.set('Idempotency-Key', `authz-matrix-${String(n).padStart(8, '0')}`)
		.send({});

describe('authorization matrix (generated from the routes)', () => {
	let t: TestApp;
	let routes: Route[];
	beforeAll(async () => {
		t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		routes = discoverRoutes(t);
	});
	afterAll(async () => t.close());

	it('every non-public route refuses a caller without a valid token (401)', async () => {
		const guarded = routes.filter((r) => r.auth !== 'public');
		expect(guarded.length).toBeGreaterThan(150);
		const wrong: string[] = [];
		let n = 0;
		for (const r of guarded) {
			for (const headers of [
				{},
				{ Authorization: 'Bearer not-a-token' },
				{ Authorization: 'x' },
			] as Record<string, string>[]) {
				const res = await call(t, r, headers, n++);
				if (res.status !== 401) wrong.push(`${res.status} ${r.method} ${r.path}`);
			}
		}
		expect(wrong).toEqual([]);
	});

	it('every staff route follows the role table: 403 without the permission, through with it', async () => {
		// Logout ends the caller's own session (tested in admin-auth); everything else is swept.
		const admin = routes.filter((r) => r.auth === 'admin' && !r.path.endsWith('/auth/logout'));
		expect(admin.length).toBeGreaterThan(40);
		const staff = await Promise.all(
			ROLES.map(async (role) => ({
				role,
				...(await loginAdmin(t, `matrix-${role.toLowerCase()}@qareebgo.test`, role)),
			})),
		);
		const wrong: string[] = [];
		let n = 0;
		for (const r of admin) {
			for (const s of staff) {
				const allowed = r.perms.every((p) => hasPermission(s.role, p));
				const res = await call(t, r, s.auth, n++);
				if (res.status >= 500) wrong.push(`5xx ${res.status} ${r.method} ${r.path} as ${s.role}`);
				else if (!allowed && res.status !== 403)
					wrong.push(`NOT REFUSED ${res.status} ${r.method} ${r.path} as ${s.role}`);
				else if (allowed && (res.status === 401 || res.status === 403))
					wrong.push(`WRONGLY REFUSED ${res.status} ${r.method} ${r.path} as ${s.role}`);
			}
		}
		expect(wrong).toEqual([]);
	});

	it('public routes never fail with 5xx on empty or random input', async () => {
		const wrong: string[] = [];
		let n = 0;
		for (const r of routes.filter((x) => x.auth === 'public')) {
			const res = await call(t, r, {}, n++);
			if (res.status >= 500) wrong.push(`${res.status} ${r.method} ${r.path}`);
		}
		expect(wrong).toEqual([]);
	});
});
