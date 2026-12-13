import { describe, expect, it } from 'vitest';
import { makerOf } from './makers';

describe('phone maker for the battery-saver guide', () => {
	it('groups brands into the maker whose settings they share', () => {
		expect(makerOf('Xiaomi', 'Redmi')).toBe('xiaomi');
		expect(makerOf(undefined, 'POCO')).toBe('xiaomi');
		expect(makerOf('realme')).toBe('oppo');
		expect(makerOf('vivo')).toBe('vivo');
		expect(makerOf('INFINIX MOBILITY LIMITED')).toBe('transsion');
		expect(makerOf('TECNO')).toBe('transsion');
		expect(makerOf('samsung')).toBe('samsung');
	});

	it('anything else gets the general steps', () => {
		expect(makerOf('Google', 'google')).toBe('other');
		expect(makerOf(undefined, null)).toBe('other');
	});
});
