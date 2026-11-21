import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../text/csv';
import {
	deliveredOrderLines,
	isBalanced,
	lastBillWeek,
	nextBillRun,
	shopBalanceView,
} from './ledger';

/** Small seeded generator: the same "random" cases on every run (no extra dependency). */
function rng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

describe('ledger postings (property tests, 2 000 seeded cases)', () => {
	it('every delivered-order posting balances, has no zero lines, and the shop owes exactly C + P', () => {
		const r = rng(42);
		for (let i = 0; i < 2000; i++) {
			const c = r() < 0.1 ? 0 : Math.floor(r() * 5_000_000);
			const p = r() < 0.3 ? 0 : Math.floor(r() * 50_000);
			const lines = deliveredOrderLines({
				shopId: 's',
				commissionPaisa: c,
				platformDeliveryCutPaisa: p,
			});
			if (c + p === 0) {
				expect(lines).toEqual([]);
				continue;
			}
			expect(isBalanced(lines)).toBe(true);
			expect(lines.every((l) => l.amountPaisa > 0)).toBe(true);
			const owed = lines.find((l) => l.account === 'SHOP:s:PAYABLE');
			expect(owed).toEqual({ account: 'SHOP:s:PAYABLE', direction: 'DEBIT', amountPaisa: c + p });
		}
	});

	it('a ledger built from random postings and payments always sums to zero', () => {
		const r = rng(7);
		const balances = new Map<string, number>();
		for (let i = 0; i < 2000; i++) {
			const shop = `shop-${Math.floor(r() * 5)}`;
			const lines =
				r() < 0.7
					? deliveredOrderLines({
							shopId: shop,
							commissionPaisa: Math.floor(r() * 100_000) + 1,
							platformDeliveryCutPaisa: Math.floor(r() * 2_000),
						})
					: (() => {
							const a = Math.floor(r() * 50_000) + 1;
							return [
								{ account: 'PLATFORM:CASH', direction: 'DEBIT' as const, amountPaisa: a },
								{ account: `SHOP:${shop}:PAYABLE`, direction: 'CREDIT' as const, amountPaisa: a },
							];
						})();
			expect(isBalanced(lines)).toBe(true);
			for (const l of lines)
				balances.set(
					l.account,
					(balances.get(l.account) ?? 0) + (l.direction === 'DEBIT' ? 1 : -1) * l.amountPaisa,
				);
		}
		expect([...balances.values()].reduce((a, b) => a + b, 0)).toBe(0);
	});

	it('refuses unbalanced, zero, fractional or one-sided postings', () => {
		const d = (n: number) => ({ account: 'a', direction: 'DEBIT' as const, amountPaisa: n });
		const c = (n: number) => ({ account: 'b', direction: 'CREDIT' as const, amountPaisa: n });
		expect(isBalanced([d(10), c(9)])).toBe(false);
		expect(isBalanced([d(0), c(0)])).toBe(false);
		expect(isBalanced([d(1.5), c(1.5)])).toBe(false);
		expect(isBalanced([d(10)])).toBe(false);
		expect(() =>
			deliveredOrderLines({ shopId: 's', commissionPaisa: -1, platformDeliveryCutPaisa: 0 }),
		).toThrow();
	});

	it('shop balance in words: positive = owes, negative = credit', () => {
		expect(shopBalanceView(500)).toEqual({ state: 'OWES', amountPaisa: 500 });
		expect(shopBalanceView(-200)).toEqual({ state: 'CREDIT', amountPaisa: 200 });
		expect(shopBalanceView(0)).toEqual({ state: 'SETTLED', amountPaisa: 0 });
	});
});

describe('bill week (Monday–Sunday, Pakistan time)', () => {
	it('Monday 00:30 PKT bills the week that just ended', () => {
		// 2026-11-23 is a Monday; 00:30 PKT = Sunday 19:30 UTC.
		const w = lastBillWeek(new Date('2026-11-22T19:30:00Z'));
		expect(w).toMatchObject({ startDate: '2026-11-16', endDate: '2026-11-22' });
		expect(w.start.toISOString()).toBe('2026-11-15T19:00:00.000Z');
		expect(w.end.toISOString()).toBe('2026-11-22T19:00:00.000Z');
	});
	it('late Sunday PKT still belongs to the week before', () => {
		const w = lastBillWeek(new Date('2026-11-22T18:59:00Z')); // Sunday 23:59 PKT
		expect(w).toMatchObject({ startDate: '2026-11-09', endDate: '2026-11-15' });
	});
	it('the next run is the coming Monday 00:05 PKT', () => {
		expect(nextBillRun(new Date('2026-11-21T10:00:00Z')).toISOString()).toBe(
			'2026-11-22T19:05:00.000Z',
		);
	});
});

describe('CSV export', () => {
	it('neutralises formulas and quotes commas/quotes/new lines', () => {
		expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
		expect(csvCell('+92300')).toBe("'+92300");
		expect(csvCell(-500)).toBe('-500');
		expect(csvCell('a,b')).toBe('"a,b"');
		expect(
			toCsv([
				['a', 1],
				[null, '@x'],
			]),
		).toBe("a,1\r\n,'@x\r\n");
	});
});
