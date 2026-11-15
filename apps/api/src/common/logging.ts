/**
 * Structured JSON logs with a request id on every line. Personal data is redacted
 * (CLAUDE.md rule 6): tokens, cookies, OTPs, phone numbers, CNICs, passwords never reach the logs.
 * Request/response bodies are not logged at all.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import { v7 as uuidv7 } from 'uuid';
import type { Env } from '../config/env.js';

export const REDACT_PATHS = [
	'req.headers.authorization',
	'req.headers.cookie',
	'req.headers["x-refresh-token"]',
	'res.headers["set-cookie"]',
	'*.password',
	'*.otp',
	'*.code',
	'*.refreshToken',
	'*.accessToken',
	'*.cnic',
	'*.phone',
	'*.phoneE164',
	'*.totp',
	'*.secret',
];

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

export function loggerParams(env: Env): Params {
	return {
		pinoHttp: {
			level: env.LOG_LEVEL,
			redact: { paths: REDACT_PATHS, censor: '[redacted]' },
			// Reuse a caller-provided id (load balancer, app) only if it looks safe; otherwise make one.
			genReqId: (req: IncomingMessage, res: ServerResponse) => {
				const incoming = req.headers['x-request-id'];
				const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : uuidv7();
				res.setHeader('X-Request-Id', id);
				return id;
			},
			autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/health') },
			serializers: {
				// Only method + path: query strings can contain phone numbers or tokens.
				req: (req: { id: string; method: string; url: string }) => ({
					id: req.id,
					method: req.method,
					path: req.url.split('?')[0],
				}),
				res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
			},
			transport: env.LOG_PRETTY
				? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } }
				: undefined,
		},
	};
}
