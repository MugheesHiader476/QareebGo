'use server';
/**
 * Server actions for staff login. They run on the admin server; passwords and tokens never
 * reach browser JavaScript. Cookies can be set here (not during page rendering).
 */
import {
	adminLoginBody,
	type AdminLoginResponse,
	type AdminSession,
	nearestForwardedFor,
	safeRedirectPath,
} from '@qareebgo/shared';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api';
import {
	CHALLENGE_COOKIE,
	CHALLENGE_COOKIE_OPTIONS,
	readChallenge,
	readSession,
	sealChallenge,
	sealSession,
	SESSION_COOKIE,
	SESSION_COOKIE_OPTIONS,
	toStaffSession,
} from '@/lib/session';

export type FormState = { error?: string; email?: string };

/** The staff member's IP, so the API rate-limits per person, not per admin server. */
async function clientIp(): Promise<string | undefined> {
	const h = await headers();
	// The LAST entry is the one the nearest proxy (Cloudflare tunnel) appended; earlier entries are
	// written by the client and would let anyone dodge the API's per-IP staff login limits (SEC-F06).
	return nearestForwardedFor(h.get('x-forwarded-for')) || h.get('x-real-ip') || undefined;
}

/** Only allow redirects to pages of this panel (no open redirects — SEC-F05). */
const safeNext = safeRedirectPath;

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
	const parsed = adminLoginBody.safeParse({
		email: form.get('email'),
		password: form.get('password'),
	});
	const email = String(form.get('email') ?? '');
	if (!parsed.success) return { error: 'Enter your work email and password.', email };

	let result: AdminLoginResponse;
	try {
		result = await apiFetch<AdminLoginResponse>('/admin/auth/login', {
			method: 'POST',
			body: parsed.data,
			forwardedFor: await clientIp(),
		});
	} catch (error) {
		return {
			error: error instanceof ApiError ? error.message : 'Login failed. Please try again.',
			email,
		};
	}

	const jar = await cookies();
	jar.set(
		CHALLENGE_COOKIE,
		await sealChallenge({
			challengeToken: result.challengeToken,
			email: parsed.data.email,
			...(result.step === 'TOTP_SETUP'
				? { otpauthUrl: result.otpauthUrl, manualKey: result.manualKey }
				: {}),
		}),
		CHALLENGE_COOKIE_OPTIONS,
	);
	redirect(`/login/verify?next=${encodeURIComponent(safeNext(form.get('next')))}`);
}

export async function verifyCodeAction(_prev: FormState, form: FormData): Promise<FormState> {
	const jar = await cookies();
	const challenge = await readChallenge(jar.get(CHALLENGE_COOKIE)?.value);
	if (!challenge) redirect('/login?reason=expired');

	const code = String(form.get('code') ?? '').replace(/\s/g, '');
	if (!/^\d{6}$/.test(code))
		return { error: 'Enter the 6-digit code from your authenticator app.' };

	let session: AdminSession;
	try {
		session = await apiFetch<AdminSession>('/admin/auth/totp', {
			method: 'POST',
			body: { challengeToken: challenge.challengeToken, code },
			forwardedFor: await clientIp(),
		});
	} catch (error) {
		if (error instanceof ApiError && error.code === 'CHALLENGE_INVALID')
			redirect('/login?reason=expired');
		return {
			error: error instanceof ApiError ? error.message : 'Could not check the code. Try again.',
		};
	}

	jar.set(SESSION_COOKIE, await sealSession(toStaffSession(session)), SESSION_COOKIE_OPTIONS);
	jar.delete(CHALLENGE_COOKIE);
	redirect(safeNext(form.get('next')));
}

export async function logoutAction(): Promise<void> {
	const jar = await cookies();
	const session = await readSession(jar.get(SESSION_COOKIE)?.value);
	if (session) {
		await apiFetch('/admin/auth/logout', { method: 'POST', token: session.accessToken }).catch(
			() => undefined,
		);
	}
	jar.delete(SESSION_COOKIE);
	redirect('/login?reason=logged-out');
}
