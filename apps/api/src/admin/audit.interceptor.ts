/**
 * Records every successful staff WRITE (POST/PUT/PATCH/DELETE on @AdminOnly routes) in the
 * audit log automatically, so no admin endpoint can forget. Name the action with
 * @Audit('shop.approve', 'shop'); otherwise "<METHOD> <route>" is used.
 * Login/logout are recorded explicitly by AdminAuthService (they happen before a staff token exists).
 */
import {
	type CallHandler,
	type ExecutionContext,
	Injectable,
	type NestInterceptor,
	SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type Observable, tap } from 'rxjs';
import type { AuthedRequest } from '../auth/auth-context.js';
import { AuditService } from './audit.service.js';

export const AUDIT_META = 'qareebgo:audit';
export type AuditMeta = { action: string; entityType?: string };

export const Audit = (action: string, entityType?: string) =>
	SetMetadata(AUDIT_META, { action, entityType } satisfies AuditMeta);

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class AuditInterceptor implements NestInterceptor {
	constructor(
		private readonly reflector: Reflector,
		private readonly audit: AuditService,
	) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const req = context
			.switchToHttp()
			.getRequest<
				AuthedRequest & {
					method: string;
					params?: Record<string, string>;
					route?: { path?: string };
					body?: unknown;
				}
			>();
		if (!req.admin || !WRITE_METHODS.has(req.method)) return next.handle();
		const meta = this.reflector.get<AuditMeta | undefined>(AUDIT_META, context.getHandler());
		return next.handle().pipe(
			tap(() => {
				void this.audit.record({
					actorType: 'ADMIN',
					actorId: req.admin?.id,
					action: meta?.action ?? `${req.method} ${req.route?.path ?? ''}`,
					entityType: meta?.entityType ?? null,
					entityId: req.params?.id ?? null,
					after: req.body ?? undefined,
					ip: req.ip ?? null,
					requestId: req.id ?? null,
				});
			}),
		);
	}
}
