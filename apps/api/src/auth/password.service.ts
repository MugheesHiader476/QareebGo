/**
 * Passwords and recovery codes for phone + password sign-in (D-089, docs/plan/05 §1).
 *  - argon2id (same as staff passwords). A login for an unknown number still runs one argon2 check
 *    against a dummy hash, so timing does not reveal whether a number is registered.
 *  - Recovery codes: 80 random bits shown once (4×4 base32), stored as an HMAC; single use.
 *  - Staff reset codes: 50 random bits, 30 minutes, single use, HMAC stored (docs/plan/05 §1 recovery).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const RESET_CODE_MINUTES = 30;

function base32(bytes: Buffer, length: number): string {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5 && out.length < length) {
			out += B32[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	return out;
}

@Injectable()
export class PasswordService {
	private readonly dummy: Promise<string>;

	constructor(@InjectEnv() private readonly env: Env) {
		this.dummy = argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });
	}

	hash(password: string): Promise<string> {
		return argon2.hash(password, { type: argon2.argon2id });
	}

	/** Constant effort: always one argon2 verification, even without a stored hash. */
	async verify(hash: string | null, password: string): Promise<boolean> {
		const ok = await argon2.verify(hash ?? (await this.dummy), password).catch(() => false);
		return hash !== null && ok;
	}

	/** Same digits as the phone number (e.g. "3001234567") are refused as a password. */
	looksLikePhone(password: string, phoneE164: string): boolean {
		const digits = password.replace(/\D/g, '');
		return digits.length >= 7 && phoneE164.replace(/\D/g, '').includes(digits);
	}

	/** New recovery code: 16 chars, shown as XXXX-XXXX-XXXX-XXXX. */
	newRecoveryCode(): { code: string; hash: Uint8Array<ArrayBuffer> } {
		const raw = base32(randomBytes(10), 16);
		return { code: raw.match(/.{4}/g)?.join('-') ?? raw, hash: this.codeHash(raw) };
	}

	/** New staff reset code: 10 chars, valid RESET_CODE_MINUTES. */
	newResetCode(): { code: string; hash: Uint8Array<ArrayBuffer>; expiresAt: Date } {
		const raw = base32(randomBytes(7), 10);
		return {
			code: raw,
			hash: this.codeHash(raw),
			expiresAt: new Date(Date.now() + RESET_CODE_MINUTES * 60_000),
		};
	}

	codeHash(code: string): Uint8Array<ArrayBuffer> {
		return new Uint8Array(
			createHmac('sha256', this.env.OTP_HMAC_SECRET).update(`pw-code:${code}`).digest(),
		);
	}

	sameHash(stored: Uint8Array | null, code: string): boolean {
		if (!stored) return false;
		const candidate = this.codeHash(code);
		return stored.length === candidate.length && timingSafeEqual(stored, candidate);
	}
}
