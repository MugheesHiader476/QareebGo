/**
 * Records every successful staff WRITE (POST/PUT/PATCH/DELETE on @AdminOnly routes) in the
 * audit log automatically, so no admin endpoint can forget. Name the action with
 * @Audit('shop.approve', 'shop'); otherwise "<METHOD> <route>" is used.
 * Login/logout are recorded explicitly by AdminAuthService (they happen before a staff token exists).
 *
 * The write is AWAITED before the response is sent. If it fails, the error is logged (no request
 * data: Prisma messages can echo the body) and the response still goes out, because the staff
 * action itself has already been committed.
 */
import {
	type CallHandler,
	type ExecutionContext,
	Injectable,
	Logger,
	type NestInterceptor,
	SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { catchError, concatMap, from, map, type Observable, of } from 'rxjs';
import type { AuthedRequest } from '../auth/auth-context.js';
import { AuditService } from './audit.service.js';

export const AUDIT_META = 'qareebgo:audit';
export type AuditMeta = { action: string; entityType?: string };

export const Audit = (action: string, entityType?: string) =>
	SetMetadata(AUDIT_META, { action, entityType } satisfies AuditMeta);

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class AuditInterceptor implements NestInterceptor {
	private readonly logger = new Logger('Audit');

	constructor(
		private readonly reflector: Reflector,
		private readonly audit: AuditService,
	) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const req = context.switchToHttp().getRequest<
			AuthedRequest & {
				method: string;
				params?: Record<string, string>;
				route?: { path?: string };
				body?: unknown;
			}
		>();
		if (!req.admin || !WRITE_METHODS.has(req.method)) return next.handle();
		const meta = this.reflector.get<AuditMeta | undefined>(AUDIT_META, context.getHandler());
		const action = meta?.action ?? `${req.method} ${req.route?.path ?? ''}`;
		return next.handle().pipe(
			concatMap((value) =>
				from(
					this.audit.record({
						actorType: 'ADMIN',
						actorId: req.admin?.id,
						action,
						entityType: meta?.entityType ?? null,
						entityId: req.params?.id ?? null,
						after: req.body ?? undefined,
						ip: req.ip ?? null,
						requestId: req.id ?? null,
					}),
				).pipe(
					map(() => value),
					catchError((error: unknown) => {
						const { name, code } = error as { name?: string; code?: string };
						this.logger.error(
							{ action, requestId: req.id ?? null, error: name ?? 'Error', code },
							'Audit log write failed',
						);
						return of(value);
					}),
				),
			),
		);
	}
}
