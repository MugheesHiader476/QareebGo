/**
 * Business errors with a stable machine `code` (docs/plan/06-api-spec.md §1).
 * Clients switch on `code`; `message` is for people.
 *
 * 404 is used for both "not found" and "not yours" so attackers cannot probe other people's ids.
 */
export class AppError extends Error {
	override name = 'AppError';

	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details?: unknown,
		readonly headers?: Record<string, string>,
	) {
		super(message);
	}

	static badRequest(code: string, message: string, details?: unknown) {
		return new AppError(400, code, message, details);
	}
	static unauthorized(code = 'UNAUTHORIZED', message = 'Please log in again.') {
		return new AppError(401, code, message);
	}
	static forbidden(code = 'FORBIDDEN', message = 'You are not allowed to do this.') {
		return new AppError(403, code, message);
	}
	static notFound(code = 'NOT_FOUND', message = 'Not found.') {
		return new AppError(404, code, message);
	}
	static conflict(code: string, message: string, details?: unknown) {
		return new AppError(409, code, message, details);
	}
	static unprocessable(code: string, message: string, details?: unknown) {
		return new AppError(422, code, message, details);
	}
	static tooManyRequests(retryAfterSeconds: number, code = 'RATE_LIMITED', message?: string) {
		return new AppError(
			429,
			code,
			message ?? `Too many attempts. Try again in ${Math.max(1, retryAfterSeconds)} seconds.`,
			{ retryAfterSeconds },
			{ 'Retry-After': String(Math.max(1, retryAfterSeconds)) },
		);
	}
}
