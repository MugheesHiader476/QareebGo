/**
 * Staff session stored in ONE encrypted, httpOnly, SameSite=Strict cookie (docs/plan/03 §3).
 * The browser never sees the API tokens: only this server can decrypt the cookie.
 * A second short-lived cookie holds the half-finished login (between password and code).
 */
import 'server-only';
import { createHash } from 'node:crypto';
import type { AdminMe } from '@qareebgo/shared';
import { EncryptJWT, jwtDecrypt } from 'jose';

export const SESSION_COOKIE = 'qg_admin';
export const CHALLENGE_COOKIE = 'qg_admin_login';
const SESSION_MAX_AGE = 12 * 60 * 60; // matches the API's 12-hour absolute limit
const CHALLENGE_MAX_AGE = 5 * 60;

export type StaffSession = {
	accessToken: string;
	/** Epoch ms when the access token expires. */
	accessExpiresAt: number;
	refreshToken: string;
	admin: AdminMe;
};

export type LoginChallenge = {
	challengeToken: string;
	email: string;
	/** Present only on first login: QR setup for the authenticator app. */
	otpauthUrl?: string;
	manualKey?: string;
};

function key(): Uint8Array {
	const secret = process.env.SESSION_SECRET;
	if (!secret || secret.length < 32 || /replace-me/.test(secret)) {
		throw new Error(
			'SESSION_SECRET must be set to 32+ random characters (see apps/admin/.env.example)',
		);
	}
	// A256GCM needs exactly 32 bytes.
	return new Uint8Array(createHash('sha256').update(secret).digest());
}

async function seal(payload: object, maxAgeSeconds: number): Promise<string> {
	return new EncryptJWT(payload as Record<string, unknown>)
		.setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
		.setIssuedAt()
		.setExpirationTime(`${maxAgeSeconds}s`)
		.encrypt(key());
}

async function unseal<T>(value: string | undefined): Promise<T | null> {
	if (!value) return null;
	try {
		const { payload } = await jwtDecrypt(value, key());
		return payload as unknown as T;
	} catch {
		return null;
	}
}

export const sealSession = (s: StaffSession) => seal(s, SESSION_MAX_AGE);
export const readSession = (value: string | undefined) => unseal<StaffSession>(value);
export const sealChallenge = (c: LoginChallenge) => seal(c, CHALLENGE_MAX_AGE);
export const readChallenge = (value: string | undefined) => unseal<LoginChallenge>(value);

export const cookieOptions = (maxAge: number) => ({
	httpOnly: true,
	secure: process.env.NODE_ENV === 'production',
	sameSite: 'strict' as const,
	path: '/',
	maxAge,
});
export const SESSION_COOKIE_OPTIONS = cookieOptions(SESSION_MAX_AGE);
export const CHALLENGE_COOKIE_OPTIONS = cookieOptions(CHALLENGE_MAX_AGE);

/** Turns the API's session response into what we keep in the cookie. */
export function toStaffSession(body: {
	accessToken: string;
	accessTokenExpiresIn: number;
	refreshToken: string;
	admin: AdminMe;
}): StaffSession {
	return {
		accessToken: body.accessToken,
		accessExpiresAt: Date.now() + body.accessTokenExpiresIn * 1000,
		refreshToken: body.refreshToken,
		admin: body.admin,
	};
}
