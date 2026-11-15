/**
 * Global authentication + authorisation guard (docs/plan/05 §2.2, layers 1–2).
 *
 *  @Public()            → no token needed
 *  @AdminOnly(...perms) → staff token (admin audience) with every listed permission
 *  otherwise            → app-user token; @RequireCap(...) capabilities must all be present
 *
 * Layer 3 — ownership ("is this order yours?") — is enforced in services with the helpers in
 * ownership.ts, and every endpoint has a cross-tenant test.
 */
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Capability } from '@qareebgo/shared';
import { hasPermission, type AdminPermission } from '../admin/permissions.js';
import { AppError } from '../common/app-error.js';
import { RedisService } from '../redis/redis.service.js';
import type { AuthedRequest } from './auth-context.js';
import { ADMIN_PERMISSIONS, REQUIRED_CAPS } from './decorators.js';
import { IS_PUBLIC } from './public.decorator.js';
import { revokedSessionKey } from './session.service.js';
import { TokenService } from './token.service.js';

export const revokedAdminSessionKey = (sessionId: string) => `revoked:asid:${sessionId}`;

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly tokens: TokenService,
		private readonly redis: RedisService,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const targets = [context.getHandler(), context.getClass()];
		if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

		const req = context.switchToHttp().getRequest<AuthedRequest>();
		const token = bearer(req);
		const adminPerms = this.reflector.getAllAndOverride<AdminPermission[] | undefined>(
			ADMIN_PERMISSIONS,
			targets,
		);

		if (adminPerms) {
			const claims = await this.tokens.verifyAdmin(token);
			if ((await this.redis.client.exists(revokedAdminSessionKey(claims.sid))) === 1) {
				throw AppError.unauthorized(
					'SESSION_REVOKED',
					'Your session has ended. Please log in again.',
				);
			}
			for (const permission of adminPerms) {
				if (!hasPermission(claims.role, permission)) throw AppError.forbidden();
			}
			req.admin = {
				kind: 'admin',
				id: claims.sub,
				sessionId: claims.sid,
				role: claims.role,
				districtIds: claims.dist,
			};
			return true;
		}

		const claims = await this.tokens.verifyApp(token);
		if ((await this.redis.client.exists(revokedSessionKey(claims.sid))) === 1) {
			throw AppError.unauthorized(
				'SESSION_REVOKED',
				'Your session has ended. Please log in again.',
			);
		}
		const required =
			this.reflector.getAllAndOverride<Capability[] | undefined>(REQUIRED_CAPS, targets) ?? [];
		for (const cap of required) {
			if (!claims.cap.includes(cap))
				throw AppError.forbidden('CAPABILITY_REQUIRED', 'You cannot do this yet.');
		}
		req.user = {
			kind: 'user',
			id: claims.sub,
			sessionId: claims.sid,
			deviceId: claims.did,
			roles: claims.roles,
			capabilities: claims.cap,
		};
		return true;
	}
}

function bearer(req: AuthedRequest): string {
	const header = req.headers.authorization;
	const value = Array.isArray(header) ? header[0] : header;
	if (!value?.startsWith('Bearer ')) throw AppError.unauthorized();
	const token = value.slice(7).trim();
	if (!token || token.length > 4096) throw AppError.unauthorized();
	return token;
}
