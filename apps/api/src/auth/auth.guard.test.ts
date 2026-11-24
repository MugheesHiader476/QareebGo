import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { hasPermission, permissionsFor } from '../admin/permissions.js';
import { AppError } from '../common/app-error.js';
import type { RedisService } from '../redis/redis.service.js';
import type { AuthedRequest } from './auth-context.js';
import { AuthGuard } from './auth.guard.js';
import { ADMIN_PERMISSIONS, REQUIRED_CAPS } from './decorators.js';
import { IS_PUBLIC } from './public.decorator.js';
import type { TokenService } from './token.service.js';
import { computeCapabilities } from './users.service.js';

function contextWith(meta: Record<string, unknown>, req: AuthedRequest): ExecutionContext {
	const handler = () => undefined;
	for (const [key, value] of Object.entries(meta)) Reflect.defineMetadata(key, value, handler);
	return {
		getHandler: () => handler,
		getClass: () => class {},
		switchToHttp: () => ({ getRequest: () => req }),
	} as unknown as ExecutionContext;
}

const redis = (revoked = false) =>
	({ client: { exists: vi.fn().mockResolvedValue(revoked ? 1 : 0) } }) as unknown as RedisService;

const tokens = {
	verifyApp: vi
		.fn()
		.mockResolvedValue({ sub: 'u1', sid: 's1', did: 'd1', roles: ['BUYER'], cap: ['buyer'] }),
	verifyAdmin: vi.fn().mockResolvedValue({ sub: 'a1', sid: 's2', role: 'SUPPORT', dist: [] }),
} as unknown as TokenService;

const req = (): AuthedRequest => ({ headers: { authorization: 'Bearer token' } });

describe('AuthGuard', () => {
	const guard = (revoked = false) => new AuthGuard(new Reflector(), tokens, redis(revoked));

	it('public routes need no token', async () => {
		expect(await guard().canActivate(contextWith({ [IS_PUBLIC]: true }, { headers: {} }))).toBe(
			true,
		);
	});

	it('other routes need a Bearer token', async () => {
		await expect(guard().canActivate(contextWith({}, { headers: {} }))).rejects.toBeInstanceOf(
			AppError,
		);
	});

	it('attaches the user and enforces capabilities', async () => {
		const r = req();
		expect(await guard().canActivate(contextWith({ [REQUIRED_CAPS]: ['buyer'] }, r))).toBe(true);
		expect(r.user?.id).toBe('u1');
		await expect(
			guard().canActivate(contextWith({ [REQUIRED_CAPS]: ['shop:active'] }, req())),
		).rejects.toMatchObject({
			status: 403,
			code: 'CAPABILITY_REQUIRED',
		});
	});

	it('revoked sessions are refused even with an unexpired token', async () => {
		await expect(guard(true).canActivate(contextWith({}, req()))).rejects.toMatchObject({
			code: 'SESSION_REVOKED',
		});
	});

	it('admin routes check the role permission matrix', async () => {
		const r = req();
		expect(
			await guard().canActivate(contextWith({ [ADMIN_PERMISSIONS]: ['tickets.manage'] }, r)),
		).toBe(true);
		expect(r.admin?.role).toBe('SUPPORT');
		await expect(
			guard().canActivate(contextWith({ [ADMIN_PERMISSIONS]: ['finance.payouts'] }, req())),
		).rejects.toMatchObject({ status: 403 });
	});
});

describe('capabilities and admin permissions', () => {
	it('derives capabilities from roles and verification status', () => {
		expect(computeCapabilities({ status: 'ACTIVE', roles: ['BUYER'] })).toEqual(['buyer']);
		expect(
			computeCapabilities({
				status: 'ACTIVE',
				roles: ['BUYER', 'SHOP_OWNER'],
				shopStatus: 'PENDING_VERIFICATION',
			}),
		).toEqual(['shop:onboarding']); // a shop owner never buys (D-082)
		expect(
			computeCapabilities({
				status: 'ACTIVE',
				roles: ['BUYER', 'SHOP_OWNER', 'RIDER'],
				shopStatus: 'ACTIVE',
				riderStatus: 'ACTIVE',
			}),
		).toEqual(['shop:active', 'rider:active']);
		expect(computeCapabilities({ status: 'SUSPENDED', roles: ['BUYER'] })).toEqual([]);
	});

	it('matches the role table in docs/plan/05 §3', () => {
		expect(permissionsFor('SUPER_ADMIN')).toContain('admins.manage');
		expect(hasPermission('OPS', 'kyc.review')).toBe(true);
		expect(hasPermission('OPS', 'finance.payouts')).toBe(false);
		expect(hasPermission('FINANCE', 'kyc.documents.view')).toBe(false);
		expect(hasPermission('CATALOG', 'catalog.manage')).toBe(true);
		expect(hasPermission('SUPPORT', 'users.suspend')).toBe(false);
	});
});
