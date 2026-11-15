import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Capability } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import type { AdminPermission } from '../admin/permissions.js';
import type { AuthAdmin, AuthUser, AuthedRequest } from './auth-context.js';

export const REQUIRED_CAPS = 'qareebgo:requiredCaps';
export const ADMIN_PERMISSIONS = 'qareebgo:adminPermissions';

/** The route needs ALL these capabilities (checked against the token, then services re-check the DB for sensitive actions). */
export const RequireCap = (...caps: Capability[]) => SetMetadata(REQUIRED_CAPS, caps);

/** Admin-panel route: needs an ADMIN token with every listed permission (docs/plan/05 §3). */
export const AdminOnly = (...permissions: AdminPermission[]) =>
	SetMetadata(ADMIN_PERMISSIONS, permissions);

/** The logged-in app user. Only valid on non-public, non-admin routes. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
	const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
	if (!user) throw AppError.unauthorized();
	return user;
});

/** The logged-in staff member. Only valid on @AdminOnly routes. */
export const CurrentAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthAdmin => {
	const admin = ctx.switchToHttp().getRequest<AuthedRequest>().admin;
	if (!admin) throw AppError.unauthorized();
	return admin;
});

/** Client IP (Express resolves it from the load balancer's X-Forwarded-For via `trust proxy`). */
export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
	const req = ctx.switchToHttp().getRequest<AuthedRequest>();
	return req.ip ?? 'unknown';
});

export const UserAgent = createParamDecorator(
	(_: unknown, ctx: ExecutionContext): string | undefined => {
		const ua = ctx.switchToHttp().getRequest<AuthedRequest>().headers['user-agent'];
		return typeof ua === 'string' ? ua : undefined;
	},
);
