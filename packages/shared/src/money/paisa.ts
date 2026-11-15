/**
 * Money helpers. All money is an integer number of **paisa** (1 PKR = 100 paisa).
 * Never use floating point rupees for calculations (docs/plan/04-database.md §1, CLAUDE.md rule 1).
 *
 * In TypeScript, paisa are plain `number`s that must be safe integers (up to ~90 trillion PKR);
 * the database stores them as `bigint` and the API converts at the edge.
 */

/** Integer number of paisa. */
export type Paisa = number;

export const PAISA_PER_RUPEE = 100;
export const BPS_DENOMINATOR = 10_000;

export class MoneyError extends Error {
	override name = 'MoneyError';
}

/** Throws unless `value` is a whole number of paisa. */
export function assertPaisa(value: number, label = 'amount'): asserts value is Paisa {
	if (!Number.isSafeInteger(value)) {
		throw new MoneyError(`${label} must be a whole number of paisa, got ${value}`);
	}
}

/**
 * Converts rupees to paisa. Accepts numbers (`12.5`) or user-typed strings
 * (`"1,250"`, `"Rs 1,250.50"`). More than 2 decimal places is rejected, not rounded.
 */
export function toPaisa(rupees: number | string): Paisa {
	const text =
		typeof rupees === 'number'
			? rupees.toString()
			: rupees
					.trim()
					.replace(/^(rs\.?|pkr)\s*/i, '')
					.replace(/,/g, '');
	if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
		throw new MoneyError(`Not a valid rupee amount: "${rupees}"`);
	}
	const negative = text.startsWith('-');
	const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
	const paisa = Number(whole) * PAISA_PER_RUPEE + Number(fraction.padEnd(2, '0'));
	assertPaisa(paisa);
	return negative ? -paisa : paisa;
}

/** Converts paisa to a rupee number — for display/analytics only, never for calculation. */
export function toRupees(paisa: Paisa): number {
	assertPaisa(paisa);
	return paisa / PAISA_PER_RUPEE;
}

/**
 * Formats paisa for people: `Rs 1,250` or `Rs 1,250.50`. Western digits are used in both
 * languages (more familiar for prices — docs/plan/10 §1).
 */
export function formatPKR(paisa: Paisa): string {
	assertPaisa(paisa);
	const sign = paisa < 0 ? '-' : '';
	const abs = Math.abs(paisa);
	const whole = Math.floor(abs / PAISA_PER_RUPEE);
	const fraction = abs % PAISA_PER_RUPEE;
	const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return `${sign}Rs ${grouped}${fraction ? `.${fraction.toString().padStart(2, '0')}` : ''}`;
}

/**
 * `amount × bps / 10000`, rounded half-up to whole paisa (0.5 paisa and above rounds up).
 * Used for commission, platform cut and surcharges.
 */
export function applyBps(amount: Paisa, bps: number): Paisa {
	assertPaisa(amount);
	if (!Number.isInteger(bps) || bps < 0 || bps > BPS_DENOMINATOR) {
		throw new MoneyError(`Basis points must be an integer 0–10000, got ${bps}`);
	}
	if (amount < 0) throw new MoneyError('applyBps expects a non-negative amount');
	return Math.floor((amount * bps + BPS_DENOMINATOR / 2) / BPS_DENOMINATOR);
}

/** Rounds paisa half-up to the nearest whole rupee (cash-friendly prices such as delivery fees). */
export function roundToRupee(paisa: Paisa): Paisa {
	assertPaisa(paisa);
	return Math.floor((paisa + PAISA_PER_RUPEE / 2) / PAISA_PER_RUPEE) * PAISA_PER_RUPEE;
}

/** Sums paisa amounts, checking every value. */
export function sumPaisa(values: readonly Paisa[]): Paisa {
	return values.reduce<number>((total, value) => {
		assertPaisa(value);
		const next = total + value;
		assertPaisa(next, 'total');
		return next;
	}, 0);
}
