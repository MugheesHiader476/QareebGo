/**
 * Auto-accept (doc 18 §2.1, D-095): a proven shop can have new orders accepted straight away.
 *
 * Acceptance rate = orders the shop kept ÷ orders the shop decided, over orders placed in the last
 * 30 days. "Kept" = the shop accepted and did not later cancel. "Dropped" = rejected, not answered
 * in time (SHOP_TIMEOUT), or cancelled by the shop after accepting. Orders the buyer or staff
 * cancelled before the shop decided do not count either way.
 *
 * An auto-accepted order was not decided by the shop, so it is judged by how it ended: delivered =
 * kept; cancelled by anyone but the buyer (shop, staff, system) = dropped; buyer-cancelled or still
 * open = not counted. Otherwise a shop on auto-accept would always score 100 %.
 *
 * Staff can switch auto-accept off (D-095); the owner then cannot switch it back on for
 * `staffBlockDays`.
 */

export const AUTO_ACCEPT_RULES = {
	/** Delivered orders the shop must have (ever) before the switch is offered. */
	minDelivered: 20,
	/** 90 %, in basis points. */
	minAcceptanceBps: 9_000,
	/** Window for the acceptance rate. */
	windowDays: 30,
	/** Preparation time told to the buyer for an auto-accepted order. */
	prepMinutes: 15,
	/** After staff switch it off, the owner must wait this long to switch it on again. */
	staffBlockDays: 30,
} as const;

export type ShopReliability = {
	/** Delivered orders, ever. */
	deliveredCount: number;
	/** In the window: orders the shop kept. */
	keptCount: number;
	/** In the window: orders the shop dropped. */
	droppedCount: number;
};

/** Acceptance rate in basis points, or null when the shop decided no orders in the window. */
export function acceptanceRateBps(s: Pick<ShopReliability, 'keptCount' | 'droppedCount'>) {
	const decided = s.keptCount + s.droppedCount;
	return decided === 0 ? null : Math.floor((s.keptCount * 10_000) / decided);
}

/** May the shop switch auto-accept on? */
export function autoAcceptAllowed(s: ShopReliability): boolean {
	const rate = acceptanceRateBps(s);
	return (
		s.deliveredCount >= AUTO_ACCEPT_RULES.minDelivered &&
		rate !== null &&
		rate >= AUTO_ACCEPT_RULES.minAcceptanceBps
	);
}

/** Nightly check: switch auto-accept off when the rate has fallen below the bar (no data = keep). */
export function autoAcceptShouldStop(s: ShopReliability): boolean {
	const rate = acceptanceRateBps(s);
	return rate !== null && rate < AUTO_ACCEPT_RULES.minAcceptanceBps;
}
