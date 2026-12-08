import { describe, expect, it } from 'vitest';
import { passwordWeakness } from './password-policy.js';

describe('server password policy (owner check 5)', () => {
	it('refuses what online guessing tries first', () => {
		for (const pw of [
			'pakistan123',
			'Pakistan@786',
			'allah786!',
			'786786786',
			'qwertyuiop',
			'1q2w3e4r5t',
			'abcdefgh',
			'87654321',
			'abcabcabc',
			'aaaabbbb',
			'password2026',
			'jhang1234',
			'bismillah92',
			'ali-ali-ali',
			'2020202020',
		])
			expect(passwordWeakness(pw), pw).not.toBeNull();
	});

	it('refuses the phone number in any common writing', () => {
		for (const pw of ['03001234567', '3001234567', '923001234567', '0300-1234567'])
			expect(passwordWeakness(pw, '+923001234567'), pw).toMatch(/phone number/);
	});

	it('accepts passphrases and mixed passwords people can remember', () => {
		for (const pw of [
			'green-tea-2026',
			'meri dukan 786 jhang',
			'Chai!Paratha9',
			'rickshaw-blue-41',
			'14081990k',
		])
			expect(passwordWeakness(pw, '+923001234567'), pw).toBeNull();
	});
});
