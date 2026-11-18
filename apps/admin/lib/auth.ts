/** Page helpers: read the staff session (the proxy has already refreshed it if needed). */
import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiFetch, ApiError } from './api';
import { readSession, SESSION_COOKIE, type StaffSession } from './session';

export async function requireSession(): Promise<StaffSession> {
	const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
	if (!session) redirect('/login');
	return session;
}

/** Page shown only to staff with `permission`; others get the "not allowed" page. */
export async function requirePermission(permission: string): Promise<StaffSession> {
	const session = await requireSession();
	if (!session.admin.permissions.includes(permission)) redirect('/?denied=1');
	return session;
}

/** Authenticated API call for pages. A 401 (session ended elsewhere) sends the user to log in. */
export async function staffApi<T>(session: StaffSession, path: string): Promise<T> {
	try {
		return await apiFetch<T>(path, { token: session.accessToken });
	} catch (error) {
		if (error instanceof ApiError && error.status === 401) redirect('/login?reason=expired');
		throw error;
	}
}

export type ActionResult = { ok?: boolean; error?: string; message?: string };

/**
 * Authenticated API write for server actions. Returns a plain result for the form instead of
 * throwing, so the page can show the API's message (e.g. "Another reviewer is working on this").
 */
export async function staffWrite<T = unknown>(
	path: string,
	method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
	body?: unknown,
): Promise<{ data?: T; error?: string }> {
	const session = await requireSession();
	try {
		return { data: await apiFetch<T>(path, { method, body, token: session.accessToken }) };
	} catch (error) {
		if (error instanceof ApiError && error.status === 401) redirect('/login?reason=expired');
		if (error instanceof ApiError) {
			const details = error.details as { missing?: string[] } | undefined;
			return {
				error: details?.missing
					? `${error.message} (${details.missing.join(', ')})`
					: error.message,
			};
		}
		return { error: 'Something went wrong. Please try again.' };
	}
}
