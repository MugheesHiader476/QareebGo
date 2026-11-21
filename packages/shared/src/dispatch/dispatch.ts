/**
 * Rider matching rules (docs/plan/08-orders-and-delivery.md §3) — pure functions so the API
 * enforces them and tests can drive them with a fake clock.
 *
 *   waves      = radiiKm (3, 6, 10 km) then the whole district; each wave waits offerTtl
 *   eligible   = ACTIVE + ONLINE, vehicle big enough, within the wave radius, parcel value and
 *                cash within the rider's tier limits, not the shop's own owner, not already asked
 *   rank       = distance 60 % · rating 20 % · fairness (time since last job) 20 %
 *   strikes    = 3 inside 7 days suspends the rider (D-069)
 */
import type { TrustTier, VehicleClass } from '../enums';
import { canCarry } from '../pricing/vehicle';

export type DispatchSettings = {
	radiiKm: readonly number[];
	offerTtlSeconds: number;
	firstWaveSize: number;
	laterWaveSize: number;
	maxConcurrentJobs: number;
};

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
	radiiKm: [3, 6, 10],
	offerTtlSeconds: 45,
	firstWaveSize: 5,
	laterWaveSize: 10,
	maxConcurrentJobs: 1,
};

/** Tier limits (owner confirmed the plan defaults, D-067). Money in paisa. */
export type TierLimits = Record<TrustTier, { maxParcelValuePaisa: number; cashLimitPaisa: number }>;
export const DEFAULT_TIER_LIMITS: TierLimits = {
	NEW: { maxParcelValuePaisa: 500_000, cashLimitPaisa: 1_000_000 },
	STANDARD: { maxParcelValuePaisa: 2_500_000, cashLimitPaisa: 3_000_000 },
	TRUSTED: { maxParcelValuePaisa: 15_000_000, cashLimitPaisa: 7_500_000 },
};

export const STRIKE_LIMIT = 3;
export const STRIKE_WINDOW_DAYS = 7;
export const STRIKE_REASONS = ['DROPPED_AFTER_ACCEPT', 'NO_SHOW_AT_PICKUP', 'ADMIN'] as const;
export type StrikeReason = (typeof STRIKE_REASONS)[number];

/** Number of waves: one per radius, then one last wave across the whole district. */
export const waveCount = (s: Pick<DispatchSettings, 'radiiKm'>) => s.radiiKm.length + 1;

/** Radius of a wave in km; `null` = the whole district (last wave). */
export function waveRadiusKm(s: Pick<DispatchSettings, 'radiiKm'>, wave: number): number | null {
	if (wave < 0 || wave >= waveCount(s)) throw new RangeError(`No wave ${wave}`);
	return wave < s.radiiKm.length ? (s.radiiKm[wave] as number) : null;
}

export const waveSize = (
	s: Pick<DispatchSettings, 'firstWaveSize' | 'laterWaveSize'>,
	wave: number,
) => (wave === 0 ? s.firstWaveSize : s.laterWaveSize);

/**
 * What the dispatcher does when a wave's timer fires: run the next wave, or give up.
 * A wave that found nobody to ask is skipped straight away (no point waiting 45 s for nobody).
 */
export function nextWave(
	s: Pick<DispatchSettings, 'radiiKm'>,
	current: number,
): { action: 'wave'; wave: number } | { action: 'give_up' } {
	const next = current + 1;
	return next < waveCount(s) ? { action: 'wave', wave: next } : { action: 'give_up' };
}

export type DispatchJob = {
	requiredVehicle: VehicleClass;
	declaredValuePaisa: number;
	cashToCollectPaisa: number;
	shopOwnerUserId: string;
	/** The buyer can't deliver (and later rate) their own order. */
	buyerUserId?: string;
};

export type RiderCandidate = {
	riderId: string;
	userId: string;
	status: string;
	availability: string;
	vehicleClass: VehicleClass;
	maxParcelValuePaisa: number;
	cashLimitPaisa: number;
	cashInHandPaisa: number;
	activeJobs: number;
	distanceM: number;
	ratingAvg: number;
	ratingCount: number;
	/** Last job finished/assigned; null = never had one (most deserving). */
	lastJobAt: Date | null;
	alreadyAsked: boolean;
};

export type IneligibleReason =
	| 'NOT_ACTIVE'
	| 'NOT_ONLINE'
	| 'VEHICLE_TOO_SMALL'
	| 'TOO_FAR'
	| 'PARCEL_VALUE_OVER_LIMIT'
	| 'CASH_LIMIT'
	| 'BUSY'
	| 'OWN_SHOP'
	| 'OWN_ORDER'
	| 'ALREADY_ASKED';

/** Why a rider can't get this job (first failing rule), or null when they can. */
export function ineligibleReason(
	job: DispatchJob,
	r: RiderCandidate,
	opts: { radiusM: number | null; maxConcurrentJobs: number },
): IneligibleReason | null {
	if (r.status !== 'ACTIVE') return 'NOT_ACTIVE';
	if (r.availability !== 'ONLINE') return 'NOT_ONLINE';
	if (r.userId === job.shopOwnerUserId) return 'OWN_SHOP';
	if (job.buyerUserId && r.userId === job.buyerUserId) return 'OWN_ORDER';
	if (!canCarry(r.vehicleClass, job.requiredVehicle)) return 'VEHICLE_TOO_SMALL';
	if (opts.radiusM !== null && r.distanceM > opts.radiusM) return 'TOO_FAR';
	if (job.declaredValuePaisa > r.maxParcelValuePaisa) return 'PARCEL_VALUE_OVER_LIMIT';
	// The cash gate only matters when the shop asked the rider to collect cash (D-067).
	if (job.cashToCollectPaisa > 0 && r.cashInHandPaisa + job.cashToCollectPaisa > r.cashLimitPaisa)
		return 'CASH_LIMIT';
	if (r.activeJobs >= opts.maxConcurrentJobs) return 'BUSY';
	if (r.alreadyAsked) return 'ALREADY_ASKED';
	return null;
}

/**
 * Score 0–1 (higher = better): distance 60 %, rating 20 %, fairness 20 %.
 * Distance score falls linearly to 0 at `maxDistanceM`; riders with no ratings get a neutral 0.8;
 * fairness reaches full after 2 hours without a job.
 */
export function riderScore(
	r: Pick<RiderCandidate, 'distanceM' | 'ratingAvg' | 'ratingCount' | 'lastJobAt'>,
	now: Date,
	maxDistanceM: number,
): number {
	const distance = 1 - Math.min(1, r.distanceM / Math.max(1, maxDistanceM));
	const rating = r.ratingCount > 0 ? Math.max(0, Math.min(1, r.ratingAvg / 5)) : 0.8;
	const idleMs = r.lastJobAt ? now.getTime() - r.lastJobAt.getTime() : Number.POSITIVE_INFINITY;
	const fairness = Math.min(1, Math.max(0, idleMs) / (2 * 3_600_000));
	return 0.6 * distance + 0.2 * rating + 0.2 * fairness;
}

/** Eligible riders for a wave, best first, at most the wave size. */
export function pickWave(
	job: DispatchJob,
	candidates: readonly RiderCandidate[],
	s: DispatchSettings,
	wave: number,
	now: Date,
): RiderCandidate[] {
	const radiusKm = waveRadiusKm(s, wave);
	const radiusM = radiusKm === null ? null : radiusKm * 1000;
	const eligible = candidates.filter(
		(r) => ineligibleReason(job, r, { radiusM, maxConcurrentJobs: s.maxConcurrentJobs }) === null,
	);
	const maxDistanceM = radiusM ?? Math.max(1, ...eligible.map((r) => r.distanceM));
	return eligible
		.map((r) => ({ r, score: riderScore(r, now, maxDistanceM) }))
		.sort((a, b) => b.score - a.score || a.r.distanceM - b.r.distanceM)
		.slice(0, waveSize(s, wave))
		.map((x) => x.r);
}

/** True when the strikes inside the window reach the limit → suspend. */
export function shouldSuspendForStrikes(
	strikeTimes: readonly Date[],
	now: Date,
	limit = STRIKE_LIMIT,
	windowDays = STRIKE_WINDOW_DAYS,
): boolean {
	const from = now.getTime() - windowDays * 86_400_000;
	return strikeTimes.filter((t) => t.getTime() >= from).length >= limit;
}

/** Rider must be within this distance of the buyer's pin to mark a parcel delivered (08 §6). */
export const DROP_MAX_DISTANCE_M = 200;
/** …and of the shop to pick it up / return it. */
export const PICKUP_MAX_DISTANCE_M = 300;
export const MAX_PICKUP_CODE_TRIES = 5;
