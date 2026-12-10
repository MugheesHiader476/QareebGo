/** AES-256-GCM helpers used for CNIC numbers, TOTP secrets and payout accounts at rest. */
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt } from './crypto.js';

const KEY = Buffer.alloc(32, 7).toString('base64');

describe('encryption at rest', () => {
	it('round-trips and refuses a tampered ciphertext', () => {
		const sealed = Buffer.from(encrypt(KEY, '35202-1234567-1'));
		expect(decrypt(KEY, sealed)).toBe('35202-1234567-1');
		sealed.writeUInt8(sealed.readUInt8(sealed.length - 1) ^ 1, sealed.length - 1);
		expect(() => decrypt(KEY, sealed)).toThrow();
	});

	it('refuses a shortened authentication tag (SEC-F04)', () => {
		// A 4-byte prefix of a real GCM tag is a valid 4-byte tag. Without a fixed tag length Node
		// accepts it, so forging a value needs ~2^32 tries instead of 2^128.
		const sealed = Buffer.from(encrypt(KEY, ''));
		const truncated = sealed.subarray(0, 1 + 12 + 4);
		expect(() => decrypt(KEY, truncated)).toThrow();
	});
});
