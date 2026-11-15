/**
 * Signs and verifies access tokens (JWT, EdDSA/Ed25519, `kid` header for key rotation).
 * App tokens and admin tokens use different audiences, so one can never be used as the other.
 * Tokens carry ids and permissions only — never names, phone numbers or other personal data.
 */
import { Injectable } from '@nestjs/common';
import type { Capability, Role } from '@qareebgo/shared';
import { importPKCS8, importSPKI, jwtVerify, SignJWT, type CryptoKey, type KeyObject } from 'jose';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { unescapePem } from '../config/load-env.js';
import { AppError } from '../common/app-error.js';
import type { AdminRole } from '../generated/prisma/enums.js';

export const ISSUER = 'qareebgo';
export const AUDIENCE_APP = 'qareebgo-app';
export const AUDIENCE_ADMIN = 'qareebgo-admin';
const ALG = 'EdDSA';

export type AppTokenClaims = {
	sub: string;
	sid: string;
	did: string | null;
	roles: Role[];
	cap: Capability[];
};

export type AdminTokenClaims = {
	sub: string;
	sid: string;
	role: AdminRole;
	dist: string[];
};

type Key = CryptoKey | KeyObject;

@Injectable()
export class TokenService {
	private privateKey: Promise<Key>;
	private publicKey: Promise<Key>;

	constructor(@InjectEnv() private readonly env: Env) {
		this.privateKey = importPKCS8(unescapePem(env.JWT_PRIVATE_KEY_PEM), ALG);
		this.publicKey = importSPKI(unescapePem(env.JWT_PUBLIC_KEY_PEM), ALG);
	}

	async signApp(claims: AppTokenClaims): Promise<{ token: string; expiresIn: number }> {
		const expiresIn = this.env.ACCESS_TOKEN_TTL_SECONDS;
		const token = await new SignJWT({
			sid: claims.sid,
			did: claims.did,
			roles: claims.roles,
			cap: claims.cap,
		})
			.setProtectedHeader({ alg: ALG, kid: this.env.JWT_KEY_ID, typ: 'JWT' })
			.setSubject(claims.sub)
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE_APP)
			.setIssuedAt()
			.setExpirationTime(`${expiresIn}s`)
			.sign(await this.privateKey);
		return { token, expiresIn };
	}

	async signAdmin(claims: AdminTokenClaims): Promise<{ token: string; expiresIn: number }> {
		const expiresIn = this.env.ADMIN_ACCESS_TOKEN_TTL_SECONDS;
		const token = await new SignJWT({ sid: claims.sid, role: claims.role, dist: claims.dist })
			.setProtectedHeader({ alg: ALG, kid: this.env.JWT_KEY_ID, typ: 'JWT' })
			.setSubject(claims.sub)
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE_ADMIN)
			.setIssuedAt()
			.setExpirationTime(`${expiresIn}s`)
			.sign(await this.privateKey);
		return { token, expiresIn };
	}

	/** Short-lived token for an unfinished admin login (password OK, 2-step code still needed). */
	async signAdminChallenge(adminId: string, purpose: 'totp' | 'totp-setup'): Promise<string> {
		return new SignJWT({ purpose })
			.setProtectedHeader({ alg: ALG, kid: this.env.JWT_KEY_ID, typ: 'JWT' })
			.setSubject(adminId)
			.setIssuer(ISSUER)
			.setAudience(`${AUDIENCE_ADMIN}:challenge`)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(await this.privateKey);
	}

	async verifyApp(token: string): Promise<AppTokenClaims> {
		const payload = await this.verify(token, AUDIENCE_APP);
		return {
			sub: String(payload.sub),
			sid: String(payload.sid),
			did: (payload.did as string | null) ?? null,
			roles: (payload.roles as Role[]) ?? [],
			cap: (payload.cap as Capability[]) ?? [],
		};
	}

	async verifyAdmin(token: string): Promise<AdminTokenClaims> {
		const payload = await this.verify(token, AUDIENCE_ADMIN);
		return {
			sub: String(payload.sub),
			sid: String(payload.sid),
			role: payload.role as AdminRole,
			dist: (payload.dist as string[]) ?? [],
		};
	}

	async verifyAdminChallenge(token: string, purpose: 'totp' | 'totp-setup'): Promise<string> {
		const payload = await this.verify(token, `${AUDIENCE_ADMIN}:challenge`);
		if (payload.purpose !== purpose)
			throw AppError.unauthorized('CHALLENGE_INVALID', 'Please log in again.');
		return String(payload.sub);
	}

	private async verify(token: string, audience: string) {
		try {
			const { payload } = await jwtVerify(token, await this.publicKey, {
				issuer: ISSUER,
				audience,
				algorithms: [ALG],
			});
			return payload;
		} catch {
			throw AppError.unauthorized();
		}
	}
}
