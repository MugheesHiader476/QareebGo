import { describe, expect, it } from 'vitest';
import { findProhibited, isPriceOutlier, median } from './moderation';

describe('prohibited products', () => {
	it.each([
		['LPG Gas Cylinder 11.8kg', 'lpg'],
		['گیس سلنڈر', 'lpg'],
		['Fresh mutton 1kg', 'meat'],
		['beef qeema', 'meat'],
		['30 bore pistol', 'weapons'],
		['charas', 'drugs'],
		['Rolex first copy watch', 'counterfeit'],
		['veterinary injection', 'veterinary'],
	])('blocks "%s" (%s)', (text, group) => {
		expect(findProhibited(text)?.group).toBe(group);
	});

	it.each([
		'Gas stove 2 burner',
		'Weedicide 1 litre',
		'Shan chicken masala',
		'Knorr chicken noodles',
		'tota chawal 5kg',
		'Notebook copy 200 pages',
		'murghi dana 50kg',
		'Dalda cooking oil',
		'',
	])('allows "%s"', (text) => {
		expect(findProhibited(text)).toBeNull();
	});
});

describe('price outliers', () => {
	it('flags prices far above or below the usual price, but not without a usual price', () => {
		expect(isPriceOutlier(60_000, 10_000)).toBe(true);
		expect(isPriceOutlier(1_000, 10_000)).toBe(true);
		expect(isPriceOutlier(12_000, 10_000)).toBe(false);
		expect(isPriceOutlier(12_000, null)).toBe(false);
		expect(isPriceOutlier(12_000, 0)).toBe(false);
	});

	it('median of odd and even lists', () => {
		expect(median([5, 1, 3])).toBe(3);
		expect(median([4, 1, 3, 2])).toBe(2.5);
		expect(median([])).toBeNull();
	});
});
