import { type CallHandler, type ExecutionContext, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuditInterceptor } from './audit.interceptor.js';
import type { AuditService } from './audit.service.js';

const staffWrite = {
	method: 'POST',
	admin: { id: 'admin-1' },
	params: { id: 'shop-1' },
	route: { path: '/v1/admin/shops/:id/approve' },
	body: { note: 'customer phone +923001234567' },
	ip: '10.0.0.1',
	id: 'req-1',
};

function contextFor(req: object): ExecutionContext {
	return {
		getHandler: () => () => undefined,
		switchToHttp: () => ({ getRequest: () => req }),
	} as unknown as ExecutionContext;
}

const handlerReturning = (value: unknown): CallHandler => ({ handle: () => of(value) });

describe('AuditInterceptor', () => {
	afterEach(() => vi.restoreAllMocks());

	it('waits for the audit row to be written before the response goes out', async () => {
		const events: string[] = [];
		const audit = {
			record: vi.fn(async () => {
				await new Promise((resolve) => setTimeout(resolve, 20));
				events.push('audit written');
			}),
		} as unknown as AuditService;
		const interceptor = new AuditInterceptor(new Reflector(), audit);

		const result = await lastValueFrom(
			interceptor.intercept(contextFor(staffWrite), handlerReturning({ ok: true })),
		);
		events.push('response');

		expect(result).toEqual({ ok: true });
		expect(events).toEqual(['audit written', 'response']);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ actorId: 'admin-1', entityId: 'shop-1', requestId: 'req-1' }),
		);
	});

	it('a failed audit write is logged without request data, and never becomes an unhandled rejection', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
		const failure = Object.assign(new Error('insert failed: note "customer phone +923001234567"'), {
			name: 'PrismaClientKnownRequestError',
			code: 'P1001',
		});
		const audit = { record: vi.fn().mockRejectedValue(failure) } as unknown as AuditService;
		const interceptor = new AuditInterceptor(new Reflector(), audit);

		try {
			const result = await lastValueFrom(
				interceptor.intercept(contextFor(staffWrite), handlerReturning({ ok: true })),
			);
			await new Promise((resolve) => setImmediate(resolve));

			expect(result).toEqual({ ok: true });
			expect(unhandled).not.toHaveBeenCalled();
			expect(logged).toHaveBeenCalledTimes(1);
			const [details] = logged.mock.calls[0] ?? [];
			expect(details).toEqual({
				action: 'POST /v1/admin/shops/:id/approve',
				requestId: 'req-1',
				error: 'PrismaClientKnownRequestError',
				code: 'P1001',
			});
			expect(JSON.stringify(logged.mock.calls)).not.toContain('+923001234567');
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('reads and non-staff requests are not audited', async () => {
		const audit = { record: vi.fn() } as unknown as AuditService;
		const interceptor = new AuditInterceptor(new Reflector(), audit);
		await lastValueFrom(
			interceptor.intercept(contextFor({ ...staffWrite, method: 'GET' }), handlerReturning(1)),
		);
		await lastValueFrom(
			interceptor.intercept(contextFor({ ...staffWrite, admin: undefined }), handlerReturning(1)),
		);
		expect(audit.record).not.toHaveBeenCalled();
	});
});
