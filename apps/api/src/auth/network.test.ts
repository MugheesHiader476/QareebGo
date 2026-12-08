import { describe, expect, it } from 'vitest';
import { networkOf } from './auth.service.js';

describe('networkOf (lockout grouping, D-089)', () => {
	it('keeps IPv4, unwraps IPv4-mapped IPv6 and groups IPv6 by /64', () => {
		expect(networkOf('10.1.2.3')).toBe('10.1.2.3');
		expect(networkOf('::ffff:10.1.2.3')).toBe('10.1.2.3');
		expect(networkOf('2001:db8:7:8::1')).toBe('2001:db8:7:8::/64');
		expect(networkOf('2001:0db8:0007:0008:ffff:1:2:3')).toBe('2001:db8:7:8::/64');
		expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
		expect(networkOf('::1')).toBe('0:0:0:0::/64');
		expect(networkOf(undefined)).toBe('unknown');
	});
});
