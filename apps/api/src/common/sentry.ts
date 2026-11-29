/**
 * Error reports to Sentry (D-087) for the API and the worker. Off unless SENTRY_DSN is set.
 * Sentry v11 collects everything by default — here every personal-data category is OFF (no user,
 * cookies, headers, bodies, query strings or SQL), and messages are masked (phones, codes, tokens).
 * Only unexpected errors (HTTP 500s, failed background jobs, crashes) are reported.
 */
import * as Sentry from '@sentry/node';

const SECRET = /(\+?92|0)3\d{9}|\b\d{4,6}\b|Bearer\s+[\w.-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+/g;
export const scrub = (text?: string) => (text ? text.replace(SECRET, '[x]') : text);
let enabled = false;

export function initSentry(service: 'api' | 'worker'): void {
	const dsn = process.env.SENTRY_DSN;
	if (!dsn) return;
	Sentry.init({
		dsn,
		environment: process.env.NODE_ENV ?? 'development',
		serverName: service,
		tracesSampleRate: 0,
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			databaseQueryData: false,
			genAI: { inputs: false, outputs: false },
			graphQL: { document: false, variables: false },
		},
		beforeBreadcrumb: () => null,
		beforeSend(event) {
			delete event.request;
			delete event.user;
			if (event.message) event.message = scrub(event.message);
			for (const ex of event.exception?.values ?? []) ex.value = scrub(ex.value);
			return event;
		},
	});
	enabled = true;
}

/** Report an unexpected error with safe tags only (route template, request id, job name). */
export function reportError(error: unknown, tags: Record<string, string | undefined> = {}): void {
	if (!enabled) return;
	Sentry.withScope((scope) => {
		for (const [k, v] of Object.entries(tags)) if (v) scope.setTag(k, v);
		Sentry.captureException(error);
	});
}
