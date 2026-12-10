/**
 * Small crypto helpers. Secrets (OTP codes, refresh tokens, CNICs) are never stored in plain
 * text: we store keyed hashes (HMAC) or SHA-256 of random tokens, and compare in constant time.
 */
import {
	createCipheriv,
	createDecipheriv,
	createHash,
	createHmac,
	randomBytes,
	randomInt,
	timingSafeEqual,
} from 'node:crypto';

/** Plain byte array (what Prisma `Bytes` columns expect). */
export type Bytes = Uint8Array<ArrayBuffer>;
const bytes = (buf: Buffer): Bytes => new Uint8Array(buf);

export const sha256 = (value: string): Bytes => bytes(createHash('sha256').update(value).digest());

export const hmac = (secret: string, value: string): Bytes =>
	bytes(createHmac('sha256', secret).update(value).digest());

/** Constant-time equality for hashes (avoids timing attacks). */
export function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
	return a.length === b.length && timingSafeEqual(a, b);
}

/** Opaque random token for refresh tokens etc. (256 bits, URL-safe). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

/** Uniformly random numeric code with leading zeros, e.g. "048213". */
export const randomDigits = (length: number): string =>
	Array.from({ length }, () => randomInt(0, 10)).join('');

/**
 * AES-256-GCM encryption for sensitive values at rest (CNIC numbers, TOTP secrets, payout
 * account numbers — docs/plan/05 §4.3). Output = version byte | 12-byte IV | 16-byte tag | ciphertext.
 */
const VERSION = 1;
/** Fixed GCM tag length: a shorter (truncated) tag must never be accepted (SEC-F04). */
const TAG_BYTES = 16;

export function encrypt(keyBase64: string, plaintext: string): Bytes {
	const key = Buffer.from(keyBase64, 'base64');
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
	const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return bytes(Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]));
}

export function decrypt(keyBase64: string, payload: Uint8Array): string {
	const data = Buffer.from(payload);
	if (data[0] !== VERSION) throw new Error('Unknown encryption version');
	const iv = data.subarray(1, 13);
	const tag = data.subarray(13, 13 + TAG_BYTES);
	const ciphertext = data.subarray(13 + TAG_BYTES);
	const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyBase64, 'base64'), iv, {
		authTagLength: TAG_BYTES,
	});
	decipher.setAuthTag(tag);
	return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
