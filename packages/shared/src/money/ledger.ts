/**
 * Money rules after the owner's payment model (D-067, D-074): buyers pay shops directly and the
 * shop pays its rider in cash, so QareebGo never holds order money. The ledger records only what
 * each shop owes QareebGo, and what it has paid:
 *
 *   order delivered   Dr SHOP:{id}:PAYABLE  C + P   /  Cr COMMISSION_REVENUE C, Cr DELIVERY_REVENUE P
 *   shop pays a bill  Dr PLATFORM:CASH       A      /  Cr SHOP:{id}:PAYABLE A
 *   credit to a shop  Dr COMMISSION_REVENUE  X      /  Cr SHOP:{id}:PAYABLE X   (complaint, goodwill)
 *
 * C = the order's commission snapshot, P = QareebGo's delivery cut snapshot (rider jobs only).
 * Balances are debit-positive, so a POSITIVE shop balance means the shop owes QareebGo.
 */
import type { Paisa } from './paisa';
import { assertPaisa } from './paisa';

export const LEDGER_ACCOUNTS = {
	cash: 'PLATFORM:CASH',
	commission: 'PLATFORM:COMMISSION_REVENUE',
	delivery: 'PLATFORM:DELIVERY_REVENUE',
	shopPayable: (shopId: string) => `SHOP:${shopId}:PAYABLE`,
} as const;

export type LedgerLine = { account: string; direction: 'DEBIT' | 'CREDIT'; amountPaisa: Paisa };

/**
 * Lines for a delivered order. Zero amounts are left out (the database refuses 0 entries);
 * an empty array means "nothing to post" (e.g. 0 % commission, shop delivered).
 */
export function deliveredOrderLines(input: {
	shopId: string;
	commissionPaisa: Paisa;
	platformDeliveryCutPaisa: Paisa;
}): LedgerLine[] {
	const c = input.commissionPaisa;
	const p = input.platformDeliveryCutPaisa;
	assertPaisa(c, 'commissionPaisa');
	assertPaisa(p, 'platformDeliveryCutPaisa');
	if (c < 0 || p < 0) throw new RangeError('Charges cannot be negative');
	if (c + p === 0) return [];
	const lines: LedgerLine[] = [
		{ account: LEDGER_ACCOUNTS.shopPayable(input.shopId), direction: 'DEBIT', amountPaisa: c + p },
	];
	if (c > 0)
		lines.push({ account: LEDGER_ACCOUNTS.commission, direction: 'CREDIT', amountPaisa: c });
	if (p > 0) lines.push({ account: LEDGER_ACCOUNTS.delivery, direction: 'CREDIT', amountPaisa: p });
	return lines;
}

/** True when the debits equal the credits and every amount is a positive whole number of paisa. */
export function isBalanced(lines: readonly LedgerLine[]): boolean {
	if (lines.length < 2) return false;
	let sum = 0;
	for (const l of lines) {
		if (!Number.isSafeInteger(l.amountPaisa) || l.amountPaisa <= 0) return false;
		sum += l.direction === 'DEBIT' ? l.amountPaisa : -l.amountPaisa;
	}
	return sum === 0;
}

/** Shop balance (debit-positive) in words the app can show. */
export function shopBalanceView(balancePaisa: Paisa): {
	state: 'OWES' | 'SETTLED' | 'CREDIT';
	amountPaisa: Paisa;
} {
	if (balancePaisa > 0) return { state: 'OWES', amountPaisa: balancePaisa };
	if (balancePaisa < 0) return { state: 'CREDIT', amountPaisa: -balancePaisa };
	return { state: 'SETTLED', amountPaisa: 0 };
}

/** Pakistan time is UTC+5 all year. */
const PKT_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * The bill week that ENDED most recently before `at`: Monday 00:00 → next Monday 00:00 PKT
 * (owner: weekly bills, issued on Monday — D-074). `start`/`end` are UTC instants; `label` is the
 * PKT dates (`YYYY-MM-DD`, end inclusive = Sunday).
 */
export function lastBillWeek(at: Date): {
	start: Date;
	end: Date;
	startDate: string;
	endDate: string;
} {
	const pk = new Date(at.getTime() + PKT_MS);
	const dayStartPk = Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate());
	const sinceMonday = (pk.getUTCDay() + 6) % 7; // Monday = 0
	const thisMondayPk = dayStartPk - sinceMonday * DAY_MS;
	const startPk = thisMondayPk - 7 * DAY_MS;
	const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
	return {
		start: new Date(startPk - PKT_MS),
		end: new Date(thisMondayPk - PKT_MS),
		startDate: iso(startPk),
		endDate: iso(thisMondayPk - DAY_MS),
	};
}

/** Next Monday 00:05 PKT after `at` (when the weekly bill job runs). */
export function nextBillRun(at: Date): Date {
	const week = lastBillWeek(at);
	return new Date(week.end.getTime() + 7 * DAY_MS + 5 * 60_000);
}
