/**
 * Small request-safety helpers for the Next.js staff panel (security audit 2026-12).
 * Kept here so they are unit-tested; the panel itself has no test runner.
 */

/**
 * Only allow a redirect to a page of the same site. A plain "starts with /" check is not enough:
 * browsers read "/\evil.example" and "/<tab>/evil.example" as "//evil.example" (another site).
 */
export function safeRedirectPath(next: unknown): string {
	if (typeof next !== 'string' || !next.startsWith('/')) return '/';
	// Backslashes and control characters are rewritten or dropped by browsers — refuse them.
	// eslint-disable-next-line no-control-regex -- matching control characters is the point
	if (/[\\\u0000-\u001f\u007f]/.test(next)) return '/';
	const base = 'http://same.invalid';
	try {
		const url = new URL(next, base);
		return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : '/';
	} catch {
		return '/';
	}
}

/**
 * The client address from X-Forwarded-For as seen by the NEAREST proxy (the last entry). Entries
 * before it were written by the client and can be anything, so they must not drive rate limits.
 */
export function nearestForwardedFor(header: string | null | undefined): string | undefined {
	const last = header?.split(',').at(-1)?.trim();
	return last ? last : undefined;
}
