import { describe, expect, it } from 'vitest';
import { nearestForwardedFor, safeRedirectPath } from './request-safety';

describe('safeRedirectPath (staff panel ?next=, SEC-F05)', () => {
	it('keeps pages of this site', () => {
		expect(safeRedirectPath('/orders?tab=stuck')).toBe('/orders?tab=stuck');
		expect(safeRedirectPath('/finance/bills/1#top')).toBe('/finance/bills/1#top');
	});

	it.each([
		'//evil.example',
		'/\\evil.example',
		'/\\/evil.example',
		'/\t/evil.example',
		'/\n/evil.example',
		'https://evil.example',
		'javascript:alert(1)',
		'evil.example',
		'',
	])('sends %j home instead of off-site', (next) => {
		expect(safeRedirectPath(next)).toBe('/');
	});

	it('anything that is not a string goes home', () => {
		expect(safeRedirectPath(null)).toBe('/');
		expect(safeRedirectPath(undefined)).toBe('/');
		expect(safeRedirectPath(42)).toBe('/');
	});
});

describe('nearestForwardedFor (staff panel client IP, SEC-F06)', () => {
	it('uses the address the nearest proxy appended, not one the client wrote first', () => {
		expect(nearestForwardedFor('6.6.6.6, 203.0.113.9')).toBe('203.0.113.9');
		expect(nearestForwardedFor(' 203.0.113.9 ')).toBe('203.0.113.9');
	});

	it('nothing usable → undefined', () => {
		expect(nearestForwardedFor(null)).toBeUndefined();
		expect(nearestForwardedFor('')).toBeUndefined();
		expect(nearestForwardedFor(' , ')).toBeUndefined();
	});
});
