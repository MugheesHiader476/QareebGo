/**
 * Shop ranking by rating (D-099): better-rated shops come first in shop lists and in search.
 *
 * A plain average lets a shop with one 5-star review beat a shop with 200 reviews at 4.6. So the
 * rating is "smoothed": every shop starts as if it had `priorCount` reviews of `priorStars`, and
 * its real reviews pull it up or down from there. More good reviews = more trust.
 *
 *   smoothed = (avg × count + priorStars × priorCount) ÷ (count + priorCount)
 *   score    = (smoothed − 1) ÷ 4          → 0 (all 1-star) … 1 (all 5-star)
 *
 * A new shop with no reviews scores 0.625 (3.5 stars): below well-rated shops, above poorly
 * rated ones, so newcomers are still listed and can earn their place. No shop is ever hidden.
 */

export const SHOP_RANK = {
	/** Imaginary reviews every shop starts with. */
	priorCount: 5,
	/** Their stars. */
	priorStars: 3.5,
} as const;

export type RatedShop = { ratingAvg: number; ratingCount: number };

/** Smoothed stars, 1–5 (rounded to 2 decimals). */
export function smoothedStars({ ratingAvg, ratingCount }: RatedShop): number {
	const count = Math.max(0, ratingCount);
	const stars =
		(ratingAvg * count + SHOP_RANK.priorStars * SHOP_RANK.priorCount) /
		(count + SHOP_RANK.priorCount);
	return Math.round(stars * 100) / 100;
}

/** Rank score 0–1 used to order shops and to weigh search results. */
export function shopRankScore(shop: RatedShop): number {
	return Math.min(1, Math.max(0, (smoothedStars(shop) - 1) / 4));
}

/**
 * Order for shop lists: open shops first, then better rating score, then more reviews, then
 * nearer. Every shop stays in the list.
 */
export function compareShopsForBuyer(
	a: RatedShop & { isOpenNow: boolean; distanceM: number },
	b: RatedShop & { isOpenNow: boolean; distanceM: number },
): number {
	return (
		Number(b.isOpenNow) - Number(a.isOpenNow) ||
		shopRankScore(b) - shopRankScore(a) ||
		b.ratingCount - a.ratingCount ||
		a.distanceM - b.distanceM
	);
}
