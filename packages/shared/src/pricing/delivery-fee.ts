/**
 * Delivery fee (docs/plan/08-orders-and-delivery.md §4). The checkout quote and the dispatch
 * engine both call `deliveryFee()` so the buyer sees exactly what is later charged.
 *
 *   roadKm    = straight-line km × district road factor          (R2: real route distance)
 *   fee       = max(min, base + max(0, roadKm − freeKm) × perKm)
 *   fee      += night surcharge (21:00–07:00 Pakistan time)
 *   fee       → rounded to the nearest whole rupee (cash-friendly)
 *   platform  = fee × platformCutBps
 *   riderFee  = fee − platform + bump (bump = optional extra the shop adds)
 */
import type { VehicleClass } from '../enums';
import { haversineMeters, type LatLng } from '../geo/haversine';
import { applyBps, assertPaisa, MoneyError, roundToRupee, type Paisa } from '../money/paisa';

export type DeliveryFeeRule = {
	vehicleClass: VehicleClass;
	basePaisa: Paisa;
	perKmPaisa: Paisa;
	minPaisa: Paisa;
	freeKm: number;
	platformCutBps: number;
	nightSurchargeBps: number;
};

/** Pakistan Standard Time is UTC+5 all year (no daylight saving). */
const PKT_OFFSET_HOURS = 5;
export const NIGHT_START_HOUR = 21;
export const NIGHT_END_HOUR = 7;
export const DEFAULT_ROAD_FACTOR = 1.3;

export function pakistanHour(at: Date): number {
	return (at.getUTCHours() + PKT_OFFSET_HOURS) % 24;
}

export function isNightTime(at: Date): boolean {
	const hour = pakistanHour(at);
	return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

/**
 * Starting prices from the plan — placeholders until the owner confirms local rates
 * (open question Q-03). Real values live in the `delivery_fee_rules` table.
 */
export const DEFAULT_DELIVERY_FEE_RULES: Record<VehicleClass, DeliveryFeeRule> = {
	BIKE: {
		vehicleClass: 'BIKE',
		basePaisa: 8_000,
		perKmPaisa: 2_000,
		minPaisa: 8_000,
		freeKm: 0,
		platformCutBps: 1_500,
		nightSurchargeBps: 2_000,
	},
	RICKSHAW: {
		vehicleClass: 'RICKSHAW',
		basePaisa: 25_000,
		perKmPaisa: 4_000,
		minPaisa: 25_000,
		freeKm: 0,
		platformCutBps: 1_500,
		nightSurchargeBps: 2_000,
	},
	PICKUP: {
		vehicleClass: 'PICKUP',
		basePaisa: 80_000,
		perKmPaisa: 8_000,
		minPaisa: 80_000,
		freeKm: 0,
		platformCutBps: 1_500,
		nightSurchargeBps: 2_000,
	},
};

export type DeliveryFeeInput = {
	pickup: LatLng;
	drop: LatLng;
	rule: DeliveryFeeRule;
	at: Date;
	roadFactor?: number;
	/** Extra amount the shop adds to attract a rider (paid by the shop, goes to the rider). */
	bumpPaisa?: Paisa;
};

export type DeliveryFeeQuote = {
	vehicleClass: VehicleClass;
	straightLineMeters: number;
	roadMeters: number;
	isNight: boolean;
	/** What the buyer pays. */
	feePaisa: Paisa;
	/** QareebGo's cut of the fee. */
	platformCutPaisa: Paisa;
	bumpPaisa: Paisa;
	/** What the rider earns: fee − platform cut + bump. */
	riderFeePaisa: Paisa;
};

export function deliveryFee(input: DeliveryFeeInput): DeliveryFeeQuote {
	const { rule, at } = input;
	const roadFactor = input.roadFactor ?? DEFAULT_ROAD_FACTOR;
	const bumpPaisa = input.bumpPaisa ?? 0;
	assertPaisa(bumpPaisa, 'bumpPaisa');
	if (bumpPaisa < 0) throw new MoneyError('bumpPaisa cannot be negative');
	if (!(roadFactor >= 1 && roadFactor <= 3))
		throw new RangeError('roadFactor must be between 1 and 3');
	if (rule.freeKm < 0) throw new RangeError('freeKm cannot be negative');
	for (const [label, value] of [
		['basePaisa', rule.basePaisa],
		['perKmPaisa', rule.perKmPaisa],
		['minPaisa', rule.minPaisa],
	] as const) {
		assertPaisa(value, label);
		if (value < 0) throw new MoneyError(`${label} cannot be negative`);
	}

	const straightLineMeters = haversineMeters(input.pickup, input.drop);
	const roadMeters = Math.round(straightLineMeters * roadFactor);
	const chargeableKm = Math.max(0, roadMeters / 1000 - rule.freeKm);

	let fee = Math.max(
		rule.minPaisa,
		Math.floor(rule.basePaisa + chargeableKm * rule.perKmPaisa + 0.5),
	);
	const night = isNightTime(at);
	if (night) fee += applyBps(fee, rule.nightSurchargeBps);
	fee = roundToRupee(fee);

	const platformCutPaisa = applyBps(fee, rule.platformCutBps);
	return {
		vehicleClass: rule.vehicleClass,
		straightLineMeters,
		roadMeters,
		isNight: night,
		feePaisa: fee,
		platformCutPaisa,
		bumpPaisa,
		riderFeePaisa: fee - platformCutPaisa + bumpPaisa,
	};
}
