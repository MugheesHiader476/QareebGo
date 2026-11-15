/**
 * Runs before every admin page (Next.js 16 "proxy", formerly middleware):
 *  - not logged in → /login
 *  - access token expiring within a minute → refresh it with the API and update the cookie
 *    (pages can only READ cookies, so renewal must happen here)
 *  - refresh refused (revoked, idle > 30 min, 12 h limit) → back to /login
 */
import { type NextRequest, NextResponse } from 'next/server';
import { apiFetch } from '@/lib/api';
import {
	readSession,
	sealSession,
	SESSION_COOKIE,
	SESSION_COOKIE_OPTIONS,
	toStaffSession,
	type StaffSession,
} from '@/lib/session';

const REFRESH_WITHIN_MS = 60_000;

export async function proxy(request: NextRequest) {
	const { pathname, search } = request.nextUrl;
	const session = await readSession(request.cookies.get(SESSION_COOKIE)?.value);

	if (pathname.startsWith('/login')) {
		return session ? NextResponse.redirect(new URL('/', request.url)) : NextResponse.next();
	}
	if (!session) return toLogin(request, pathname + search);
	if (session.accessExpiresAt - Date.now() > REFRESH_WITHIN_MS) return NextResponse.next();

	try {
		const fresh = toStaffSession(
			await apiFetch<Parameters<typeof toStaffSession>[0]>('/admin/auth/refresh', {
				method: 'POST',
				body: { refreshToken: session.refreshToken },
			}),
		);
		const sealed = await sealSession(fresh satisfies StaffSession);
		// Make the new cookie visible to this request's page render AND send it to the browser.
		request.cookies.set(SESSION_COOKIE, sealed);
		const response = NextResponse.next({ request: { headers: request.headers } });
		response.cookies.set(SESSION_COOKIE, sealed, SESSION_COOKIE_OPTIONS);
		return response;
	} catch {
		const response = toLogin(request, pathname + search, 'expired');
		response.cookies.delete(SESSION_COOKIE);
		return response;
	}
}

function toLogin(request: NextRequest, next: string, reason?: string) {
	const url = new URL('/login', request.url);
	if (next && next !== '/') url.searchParams.set('next', next);
	if (reason) url.searchParams.set('reason', reason);
	return NextResponse.redirect(url);
}

export const config = {
	// Everything except Next's own files and static assets.
	matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|brand/).*)'],
};
