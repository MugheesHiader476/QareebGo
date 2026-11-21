import { describe, expect, it } from 'vitest';
import {
	DEFAULT_DISPATCH_SETTINGS as S,
	type DispatchJob,
	ineligibleReason,
	nextWave,
	pickWave,
	type RiderCandidate,
	riderScore,
	shouldSuspendForStrikes,
	waveCount,
	waveRadiusKm,
} from './dispatch';

const now = new Date('2026-11-20T10:00:00Z');
const job: DispatchJob = {
	requiredVehicle: 'BIKE',
	declaredValuePaisa: 300_000,
	cashToCollectPaisa: 0,
	shopOwnerUserId: 'owner',
};
const rider = (over: Partial<RiderCandidate> = {}): RiderCandidate => ({
	riderId: over.riderId ?? 'r',
	userId: over.userId ?? `u-${over.riderId ?? 'r'}`,
	status: 'ACTIVE',
	availability: 'ONLINE',
	vehicleClass: 'BIKE',
	maxParcelValuePaisa: 500_000,
	cashLimitPaisa: 1_000_000,
	cashInHandPaisa: 0,
	activeJobs: 0,
	distanceM: 1000,
	ratingAvg: 4.5,
	ratingCount: 10,
	lastJobAt: null,
	alreadyAsked: false,
	...over,
});

describe('dispatch waves', () => {
	it('widens 3 → 6 → 10 km → whole district, then gives up', () => {
		expect(waveCount(S)).toBe(4);
		expect([0, 1, 2, 3].map((w) => waveRadiusKm(S, w))).toEqual([3, 6, 10, null]);
		expect(nextWave(S, 0)).toEqual({ action: 'wave', wave: 1 });
		expect(nextWave(S, 2)).toEqual({ action: 'wave', wave: 3 });
		expect(nextWave(S, 3)).toEqual({ action: 'give_up' });
	});

	it('a rider 5 km away is skipped in wave 0 and offered in wave 1; nobody is asked twice', () => {
		const far = rider({ riderId: 'far', distanceM: 5000 });
		expect(pickWave(job, [far], S, 0, now)).toEqual([]);
		expect(pickWave(job, [far], S, 1, now).map((r) => r.riderId)).toEqual(['far']);
		expect(pickWave(job, [{ ...far, alreadyAsked: true }], S, 2, now)).toEqual([]);
	});

	it('wave 0 asks at most 5 riders, best first (nearest wins when all else is equal)', () => {
		const riders = Array.from({ length: 8 }, (_, i) =>
			rider({ riderId: `r${i}`, distanceM: 2900 - i * 300 }),
		);
		const picked = pickWave(job, riders, S, 0, now).map((r) => r.riderId);
		expect(picked).toHaveLength(5);
		expect(picked[0]).toBe('r7');
	});

	it('fairness: of two riders at the same distance, the one idle longer ranks first', () => {
		const busy = rider({ riderId: 'busy', lastJobAt: new Date(now.getTime() - 60_000) });
		const idle = rider({ riderId: 'idle', lastJobAt: new Date(now.getTime() - 3 * 3_600_000) });
		expect(riderScore(idle, now, 3000)).toBeGreaterThan(riderScore(busy, now, 3000));
		expect(pickWave(job, [busy, idle], S, 0, now)[0]?.riderId).toBe('idle');
	});
});

describe('who may get a job', () => {
	const opts = { radiusM: 3000, maxConcurrentJobs: 1 };
	it.each([
		[{ status: 'SUSPENDED' }, 'NOT_ACTIVE'],
		[{ availability: 'OFFLINE' }, 'NOT_ONLINE'],
		[{ userId: 'owner' }, 'OWN_SHOP'],
		[{ distanceM: 3500 }, 'TOO_FAR'],
		[{ maxParcelValuePaisa: 100_000 }, 'PARCEL_VALUE_OVER_LIMIT'],
		[{ activeJobs: 1 }, 'BUSY'],
		[{ alreadyAsked: true }, 'ALREADY_ASKED'],
	] as const)('%o → %s', (over, reason) => {
		expect(ineligibleReason(job, rider(over as Partial<RiderCandidate>), opts)).toBe(reason);
	});

	it('the buyer of the order is never its rider', () => {
		expect(
			ineligibleReason({ ...job, buyerUserId: 'buyer' }, rider({ userId: 'buyer' }), opts),
		).toBe('OWN_ORDER');
	});

	it('a bike cannot take a rickshaw job; a pickup can take a bike job', () => {
		expect(ineligibleReason({ ...job, requiredVehicle: 'RICKSHAW' }, rider(), opts)).toBe(
			'VEHICLE_TOO_SMALL',
		);
		expect(ineligibleReason(job, rider({ vehicleClass: 'PICKUP' }), opts)).toBeNull();
	});

	it('the cash limit only matters when the shop asks the rider to collect cash (D-067)', () => {
		const full = rider({ cashInHandPaisa: 1_000_000 });
		expect(ineligibleReason(job, full, opts)).toBeNull();
		expect(ineligibleReason({ ...job, cashToCollectPaisa: 1 }, full, opts)).toBe('CASH_LIMIT');
	});
});

describe('strikes', () => {
	const day = 86_400_000;
	it('3 strikes inside 7 days suspend; older ones do not count', () => {
		const t = (daysAgo: number) => new Date(now.getTime() - daysAgo * day);
		expect(shouldSuspendForStrikes([t(1), t(2)], now)).toBe(false);
		expect(shouldSuspendForStrikes([t(1), t(2), t(6.9)], now)).toBe(true);
		expect(shouldSuspendForStrikes([t(1), t(2), t(8)], now)).toBe(false);
	});
});
