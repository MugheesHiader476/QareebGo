import { describe, expect, it } from 'vitest';
import {
	applyBps,
	assertPaisa,
	formatPKR,
	MoneyError,
	roundToRupee,
	sumPaisa,
	toPaisa,
	toRupees,
} from './paisa';

describe('toPaisa', () => {
	it.each([
		[1250, 125_000],
		[12.5, 1_250],
		[0.01, 1],
		['1,250', 125_000],
		['Rs 1,250.50', 125_050],
		['rs. 99.9', 9_990],
		['PKR 10', 1_000],
		[' 75 ', 7_500],
		['-20.05', -2_005],
		[0, 0],
	])('%s rupees → %s paisa', (input, expected) => {
		expect(toPaisa(input)).toBe(expected);
	});

	it.each(['12.345', 'abc', '', '1.2.3', '1e5'])('rejects %s', (input) => {
		expect(() => toPaisa(input)).toThrow(MoneyError);
	});

	it('rejects floating point noise instead of guessing', () => {
		expect(() => toPaisa(0.1 + 0.2)).toThrow(MoneyError);
	});
});

describe('formatPKR', () => {
	it.each([
		[125_000, 'Rs 1,250'],
		[125_050, 'Rs 1,250.50'],
		[5, 'Rs 0.05'],
		[0, 'Rs 0'],
		[12_345_678_900, 'Rs 123,456,789'],
		[-2_005, '-Rs 20.05'],
	])('%s → %s', (paisa, text) => {
		expect(formatPKR(paisa)).toBe(text);
	});

	it('rejects non-integer paisa', () => {
		expect(() => formatPKR(1.5)).toThrow(MoneyError);
	});
});

describe('applyBps (round half-up)', () => {
	it('5 % of Rs 1,250 = Rs 62.50', () => expect(applyBps(125_000, 500)).toBe(6_250));
	it('rounds 0.5 paisa up', () => expect(applyBps(10, 500)).toBe(1)); // 0.5 → 1
	it('rounds below 0.5 paisa down', () => expect(applyBps(9, 500)).toBe(0)); // 0.45 → 0
	it('0 % and 100 %', () => {
		expect(applyBps(1_234, 0)).toBe(0);
		expect(applyBps(1_234, 10_000)).toBe(1_234);
	});
	it('rejects bad rates and negative amounts', () => {
		expect(() => applyBps(100, 10_001)).toThrow(MoneyError);
		expect(() => applyBps(100, 2.5)).toThrow(MoneyError);
		expect(() => applyBps(-100, 500)).toThrow(MoneyError);
	});
});

describe('other helpers', () => {
	it('roundToRupee rounds half-up to whole rupees', () => {
		expect(roundToRupee(14_749)).toBe(14_700);
		expect(roundToRupee(14_750)).toBe(14_800);
		expect(roundToRupee(14_800)).toBe(14_800);
	});
	it('toRupees is for display only', () => expect(toRupees(125_050)).toBe(1250.5));
	it('sumPaisa adds and checks every value', () => {
		expect(sumPaisa([100, 250, 0])).toBe(350);
		expect(sumPaisa([])).toBe(0);
		expect(() => sumPaisa([100, 0.5])).toThrow(MoneyError);
	});
	it('assertPaisa accepts integers, rejects the rest', () => {
		expect(() => assertPaisa(10)).not.toThrow();
		expect(() => assertPaisa(Number.NaN, 'price')).toThrow(/price/);
		expect(() => assertPaisa(Number.MAX_SAFE_INTEGER + 2)).toThrow(MoneyError);
	});
});
