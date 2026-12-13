/**
 * Admin KPI dashboard (doc 18 §2.6, D-097): the pilot's daily numbers without SQL.
 * Days are Pakistan calendar days of when the order was PLACED. Rates are basis points
 * (10 000 = 100 %) and null when there is nothing to divide by.
 */
import { z } from 'zod';
import { ShopStatus } from '../enums';
import { shopHolidayView } from './shops';

export const KPI_MAX_DAYS = 31;

export const kpiQuery = z
	.object({
		/** How many days back from today (Pakistan), today included. */
		days: z.coerce.number().int().min(1).max(KPI_MAX_DAYS).default(7),
		districtId: z.uuid().optional(),
	})
	.strict();
export type KpiQuery = z.input<typeof kpiQuery>;

const rate = z.number().int().nullable();

export const kpiCounts = z.object({
	ordersPlaced: z.number().int(),
	/** Value of the orders that were delivered (paisa). */
	gmvDeliveredPaisa: z.number().int(),
	keptCount: z.number().int(),
	droppedCount: z.number().int(),
	/** Shop did not answer in time (auto-cancel) — "missed orders". */
	missedCount: z.number().int(),
	deliveredCount: z.number().int(),
	cancelledCount: z.number().int(),
	/** Orders with at least one complaint. */
	disputedCount: z.number().int(),
	riderSearches: z.number().int(),
	riderAssigned: z.number().int(),
	riderWithin10: z.number().int(),
	activeShops: z.number().int(),
	activeRiders: z.number().int(),
	/** Shop kept ÷ shop decided (same rule as auto-accept, D-095). */
	acceptanceRateBps: rate,
	/** Delivered ÷ placed. */
	completionRateBps: rate,
	/** Disputed ÷ delivered. */
	disputeRateBps: rate,
	/** Rider found within 10 minutes ÷ rider searches. */
	riderWithin10Bps: rate,
	/** Average minutes from "find a rider" to a rider accepting. */
	avgMinutesToRider: z.number().nullable(),
});
export type KpiCounts = z.infer<typeof kpiCounts>;

export const kpiDay = kpiCounts.extend({
	day: z.iso.date(),
	/** Median minutes to rider for this day (null = no rider found that day). */
	medianMinutesToRider: z.number().nullable(),
});
export type KpiDay = z.infer<typeof kpiDay>;

export const kpiResponse = z.object({
	from: z.iso.date(),
	to: z.iso.date(),
	/** Newest first; a day with no orders is all zeros. */
	days: z.array(kpiDay),
	totals: kpiCounts,
	/** When the numbers were last rebuilt (hourly), or null if never. */
	updatedAt: z.iso.datetime().nullable(),
});
export type KpiResponse = z.infer<typeof kpiResponse>;

export const kpiShopRow = z.object({
	shopId: z.uuid(),
	name: z.string(),
	status: ShopStatus.schema,
	/** Owner's pause switch. */
	isOpen: z.boolean(),
	holiday: shopHolidayView.nullable(),
	autoAccept: z.boolean(),
	ordersPlaced: z.number().int(),
	keptCount: z.number().int(),
	droppedCount: z.number().int(),
	missedCount: z.number().int(),
	acceptanceRateBps: rate,
	deliveredEver: z.number().int(),
});
export type KpiShopRow = z.infer<typeof kpiShopRow>;

export const kpiShopsResponse = z.object({
	from: z.iso.date(),
	to: z.iso.date(),
	/** Shops with orders in the range or auto-accept on; most missed orders first. */
	items: z.array(kpiShopRow),
});
export type KpiShopsResponse = z.infer<typeof kpiShopsResponse>;

export const kpiRefreshResponse = z.object({ daysRebuilt: z.number().int() });
