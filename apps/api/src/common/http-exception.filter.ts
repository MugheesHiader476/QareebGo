/**
 * Turns every error into the one error shape all clients understand:
 *   { "error": { "code", "message", "details"?, "requestId" } }
 * Unexpected errors are logged with the request id and returned as a generic 500 —
 * never a stack trace or SQL (docs/plan/13-security.md §2).
 */
import {
	type ArgumentsHost,
	Catch,
	type ExceptionFilter,
	HttpException,
	HttpStatus,
	Logger,
} from '@nestjs/common';
import { InvalidTransitionError, MoneyError } from '@qareebgo/shared';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from './app-error.js';
import { reportError } from './sentry.js';

type ErrorBody = {
	error: { code: string; message: string; details?: unknown; requestId?: string };
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
	private readonly logger = new Logger('Errors');

	catch(exception: unknown, host: ArgumentsHost): void {
		const ctx = host.switchToHttp();
		const res = ctx.getResponse<Response>();
		const req = ctx.getRequest<Request & { id?: string }>();
		const requestId = typeof req.id === 'string' ? req.id : undefined;
		const { status, body, headers } = this.toResponse(exception);
		body.error.requestId = requestId;

		if (status >= 500) {
			reportError(exception, { requestId, route: req.route?.path, method: req.method });
			this.logger.error(
				{ err: exception, requestId, method: req.method, path: req.route?.path ?? req.path },
				'Unhandled error',
			);
		}
		for (const [name, value] of Object.entries(headers ?? {})) res.setHeader(name, value);
		res.status(status).json(body);
	}

	private toResponse(exception: unknown): {
		status: number;
		body: ErrorBody;
		headers?: Record<string, string>;
	} {
		if (exception instanceof AppError) {
			return {
				status: exception.status,
				body: {
					error: { code: exception.code, message: exception.message, details: exception.details },
				},
				headers: exception.headers,
			};
		}
		if (exception instanceof ZodError) {
			return {
				status: HttpStatus.BAD_REQUEST,
				body: {
					error: {
						code: 'VALIDATION_FAILED',
						message: 'Some fields are missing or invalid.',
						details: exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
					},
				},
			};
		}
		if (exception instanceof InvalidTransitionError) {
			return {
				status: HttpStatus.CONFLICT,
				body: {
					error: { code: exception.code, message: 'This action is not possible right now.' },
				},
			};
		}
		if (exception instanceof MoneyError) {
			return {
				status: HttpStatus.UNPROCESSABLE_ENTITY,
				body: { error: { code: 'INVALID_AMOUNT', message: exception.message } },
			};
		}
		if (exception instanceof HttpException) {
			const status = exception.getStatus();
			const code =
				status === 404
					? 'NOT_FOUND'
					: status === 413
						? 'PAYLOAD_TOO_LARGE'
						: status === 400
							? 'BAD_REQUEST'
							: `HTTP_${status}`;
			const message = status === 404 ? 'Not found.' : exception.message;
			return { status, body: { error: { code, message } } };
		}
		return {
			status: HttpStatus.INTERNAL_SERVER_ERROR,
			body: {
				error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
			},
		};
	}
}
