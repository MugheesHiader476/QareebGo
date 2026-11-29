import { describe, expect, it } from 'vitest';
import { scrub } from './sentry.js';

describe('error reports never carry personal data', () => {
	it('masks phone numbers, login codes and tokens', () => {
		expect(scrub('OTP 482913 for +923001234567 / 03001234567')).toBe('OTP [x] for [x] / [x]');
		expect(scrub('Authorization: Bearer abc.def-123')).toBe('Authorization: [x]');
		expect(scrub('token eyJhbGciOi.eyJzdWIiOi.sig_part')).toBe('token [x]');
		expect(scrub('Order not found')).toBe('Order not found');
	});
});
