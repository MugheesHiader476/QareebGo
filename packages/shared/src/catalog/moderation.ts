/**
 * Product moderation rules shared by the API and the apps (docs/plan/07 §3).
 *
 *  - Prohibited words (EN / Urdu / Roman Urdu) block a product outright. Matching is on whole
 *    words / phrases after the same spelling fold as search, so "gas cylinder" is blocked but
 *    "gas stove", "weedicide" and "chicken noodles" are not.
 *  - Includes what the owner chose not to sell at all (D-045): LPG cylinders, meat, veterinary.
 *  - Price outliers (> 5× or < 0.2× the usual price of the same master product) are only flagged.
 */
import { searchKey } from '../text/normalise';

export type ProhibitedGroup =
	| 'weapons'
	| 'drugs'
	| 'alcohol'
	| 'adult'
	| 'counterfeit'
	| 'wildlife'
	| 'lpg'
	| 'meat'
	| 'veterinary';

const PROHIBITED: Record<ProhibitedGroup, readonly string[]> = {
	weapons: [
		'pistol',
		'revolver',
		'rifle',
		'gun',
		'shotgun',
		'kalashnikov',
		'bullet',
		'bullets',
		'cartridge',
		'goli barud',
		'bandook',
		'بندوق',
		'پستول',
		'کارتوس',
		'explosive',
		'pataka bomb',
	],
	drugs: [
		'charas',
		'heroin',
		'cocaine',
		'ice drug',
		'crystal meth',
		'afeem',
		'bhang',
		'چرس',
		'ہیروئن',
		'افیون',
		'weed',
	],
	alcohol: ['sharab', 'whisky', 'whiskey', 'vodka', 'wine', 'beer', 'شراب'],
	adult: ['sex toy', 'adult toy', 'porn', 'sexual'],
	counterfeit: ['replica', 'first copy', 'master copy', 'fake', 'duplicate brand'],
	wildlife: ['wildlife', 'turtle', 'tortoise', 'hiran', 'chinkara', 'tiger skin', 'ivory'],
	lpg: ['lpg', 'gas cylinder', 'cylinder gas', 'lpg cylinder', 'سلنڈر', 'گیس سلنڈر', 'silinder'],
	meat: [
		'meat',
		'mutton',
		'beef',
		'gosht',
		'qeema',
		'keema',
		'chicken meat',
		'broiler chicken',
		'zinda murgi',
		'گوشت',
		'قیمہ',
	],
	veterinary: [
		'veterinary',
		'vet medicine',
		'animal medicine',
		'janwar ki dawai',
		'جانوروں کی دوا',
	],
};

const folded = Object.entries(PROHIBITED).flatMap(([group, terms]) =>
	terms.map((term) => ({ group: group as ProhibitedGroup, tokens: searchKey(term).split(' ') })),
);

/** The first prohibited word found in the text, or null if it is allowed. */
export function findProhibited(text: string): { group: ProhibitedGroup; term: string } | null {
	const tokens = searchKey(text).split(' ').filter(Boolean);
	for (const { group, tokens: phrase } of folded) {
		for (let i = 0; i + phrase.length <= tokens.length; i += 1) {
			if (phrase.every((t, j) => tokens[i + j] === t)) return { group, term: phrase.join(' ') };
		}
	}
	return null;
}

/** Above 5× or below 0.2× the median of the same item: worth a human look. */
export const PRICE_OUTLIER_HIGH = 5;
export const PRICE_OUTLIER_LOW = 0.2;
/** A median from fewer listings than this is not trusted. */
export const PRICE_OUTLIER_MIN_SAMPLES = 3;

export function isPriceOutlier(pricePaisa: number, medianPaisa: number | null): boolean {
	if (medianPaisa === null || medianPaisa <= 0) return false;
	const ratio = pricePaisa / medianPaisa;
	return ratio > PRICE_OUTLIER_HIGH || ratio < PRICE_OUTLIER_LOW;
}

export function median(values: readonly number[]): number | null {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[mid] as number)
		: ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}
