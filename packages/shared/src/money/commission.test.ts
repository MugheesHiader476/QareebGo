import { describe, expect, it } from 'vitest';
import {
	lineCommission,
	orderCommission,
	resolveCommissionRule,
	type CommissionRule,
} from './commission';
import { MoneyError } from './paisa';

const jan = new Date('2027-01-01T00:00:00Z');
const at = new Date('2027-03-15T12:00:00Z');

const rule = (partial: Partial<CommissionRule> & Pick<CommissionRule, 'id'>): CommissionRule => ({
	scope: 'GLOBAL',
	scopeId: null,
	rateBps: 500,
	validFrom: jan,
	...partial,
});

const rules: CommissionRule[] = [
	rule({ id: 'global-5%' }),
	rule({ id: 'district-4%', scope: 'DISTRICT', scopeId: 'district-1', rateBps: 400 }),
	rule({ id: 'grocery-3%', scope: 'CATEGORY', scopeId: 'cat-grocery', rateBps: 300 }),
	rule({ id: 'electronics-7%', scope: 'CATEGORY', scopeId: 'cat-electronics', rateBps: 700 }),
	rule({ id: 'shop-vip-2%', scope: 'SHOP', scopeId: 'shop-vip', rateBps: 200 }),
];

const ctx = (overrides: Partial<Parameters<typeof resolveCommissionRule>[1]> = {}) => ({
	shopId: 'shop-1',
	districtId: 'district-1',
	categoryPath: ['cat-sugar', 'cat-grocery'],
	at,
	...overrides,
});

describe('resolveCommissionRule — first match wins', () => {
	it('shop override beats everything', () => {
		expect(resolveCommissionRule(rules, ctx({ shopId: 'shop-vip' })).id).toBe('shop-vip-2%');
	});
	it('category rule found on a parent category (sugar → grocery)', () => {
		expect(resolveCommissionRule(rules, ctx()).id).toBe('grocery-3%');
	});
	it('nearest category wins over a further parent', () => {
		const withLeaf = [
			...rules,
			rule({ id: 'sugar-1%', scope: 'CATEGORY', scopeId: 'cat-sugar', rateBps: 100 }),
		];
		expect(resolveCommissionRule(withLeaf, ctx()).id).toBe('sugar-1%');
	});
	it('falls back to district, then global', () => {
		expect(resolveCommissionRule(rules, ctx({ categoryPath: ['cat-toys'] })).id).toBe(
			'district-4%',
		);
		expect(
			resolveCommissionRule(rules, ctx({ categoryPath: ['cat-toys'], districtId: 'district-2' }))
				.id,
		).toBe('global-5%');
	});
	it('ignores rules that are not yet valid or have expired', () => {
		const timed = [
			rule({ id: 'global-5%' }),
			rule({ id: 'future', scope: 'SHOP', scopeId: 'shop-1', validFrom: new Date('2027-06-01Z') }),
			rule({ id: 'expired', scope: 'SHOP', scopeId: 'shop-1', validTo: new Date('2027-02-01Z') }),
		];
		expect(resolveCommissionRule(timed, ctx()).id).toBe('global-5%');
	});
	it('a newer overlapping rule of the same scope wins', () => {
		const overlapping = [
			rule({ id: 'old-global' }),
			rule({ id: 'new-global', validFrom: new Date('2027-03-01Z'), rateBps: 600 }),
		];
		expect(resolveCommissionRule(overlapping, ctx()).id).toBe('new-global');
	});
	it('throws when no GLOBAL rule exists (setup error)', () => {
		expect(() => resolveCommissionRule([], ctx())).toThrow(MoneyError);
	});
});

describe('lineCommission', () => {
	it('5 % of Rs 1,250 = Rs 62.50', () => {
		expect(lineCommission(125_000, rule({ id: 'g' }))).toBe(6_250);
	});
	it('applies min and max clamps', () => {
		expect(lineCommission(10_000, rule({ id: 'g', minPaisa: 1_000 }))).toBe(1_000); // 5 % = 500 → min 1,000
		expect(lineCommission(10_000_000, rule({ id: 'g', maxPaisa: 50_000 }))).toBe(50_000);
	});
	it('never exceeds the line total', () => {
		expect(lineCommission(500, rule({ id: 'g', minPaisa: 1_000 }))).toBe(500);
	});
	it('rejects non-integer totals', () => {
		expect(() => lineCommission(10.5, rule({ id: 'g' }))).toThrow(MoneyError);
	});
});

describe('orderCommission', () => {
	it('computes each line with its own rule and totals them', () => {
		const result = orderCommission(rules, {
			shopId: 'shop-1',
			districtId: 'district-1',
			at,
			lines: [
				{ lineTotal: 30_000, categoryPath: ['cat-sugar', 'cat-grocery'] }, // Rs 300 × 3 %  = Rs 9
				{ lineTotal: 450_000, categoryPath: ['cat-charger', 'cat-electronics'] }, // Rs 4,500 × 7 % = Rs 315
				{ lineTotal: 12_345, categoryPath: ['cat-toys'] }, // Rs 123.45 × 4 % = 493.8 → 494 paisa
			],
		});
		expect(result.lines.map((l) => [l.ruleId, l.commission])).toEqual([
			['grocery-3%', 900],
			['electronics-7%', 31_500],
			['district-4%', 494],
		]);
		expect(result.total).toBe(32_894);
	});
});
