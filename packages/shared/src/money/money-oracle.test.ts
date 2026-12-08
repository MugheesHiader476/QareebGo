/**
 * Independent oracle for money math (QA-M16, D-025/D-059): BigInt reference arithmetic, not the
 * app's own helpers, so a bug inside applyBps/lineCommission/deliveryFee cannot hide itself.
 */
import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../geo/haversine';
import { DEFAULT_DELIVERY_FEE_RULES, deliveryFee } from '../pricing/delivery-fee';
import { lineCommission, type CommissionRule } from './commission';
import { applyBps, roundToRupee } from './paisa';

/** Half-up (amount × bps / 10 000) in exact integers. */
const refBps = (amount: number, bps: number) =>
	Number((BigInt(amount) * BigInt(bps) + 5000n) / 10_000n);
/** Half-up to whole rupees. */
const refRupee = (paisa: number) => Number(((BigInt(paisa) + 50n) / 100n) * 100n);

function* seeded(n: number, max: number) {
	let x = 123_456_789; // deterministic LCG
	for (let i = 0; i < n; i++) {
		x = (x * 1_103_515_245 + 12_345) % 2 ** 31;
		yield Math.floor((x / 2 ** 31) * max);
	}
}

const GLOBAL_5: CommissionRule = {
	id: 'g',
	scope: 'GLOBAL',
	scopeId: null,
	rateBps: 500,
	minPaisa: null,
	maxPaisa: null,
} as CommissionRule;

describe('money oracle (QA-M16)', () => {
	it('applyBps and 5 % commission equal the BigInt half-up reference (boundaries + 5 000 seeded amounts)', () => {
		const amounts = [
			0,
			1,
			9,
			10,
			99,
			100,
			199,
			200,
			9_999,
			10_000,
			10_001,
			99_999_999,
			1_000_000_000,
			...seeded(5000, 50_000_000),
		];
		for (const a of amounts)
			for (const bps of [0, 1, 500, 1_500, 2_000, 9_999, 10_000])
				expect(applyBps(a, bps), `${a}×${bps}`).toBe(refBps(a, bps));
		for (const a of amounts)
			expect(lineCommission(a, GLOBAL_5), `line ${a}`).toBe(Math.min(refBps(a, 500), a));
		// exact half cases round up (D-025): 10 paisa × 5 % = 0.5 → 1
		expect(applyBps(10, 500)).toBe(1);
		expect(applyBps(30, 500)).toBe(2);
	});

	it('roundToRupee equals the half-up reference', () => {
		for (const p of [0, 49, 50, 51, 149, 150, 12_345, ...seeded(2000, 10_000_000)])
			expect(roundToRupee(p), `${p}`).toBe(refRupee(p));
	});

	it('delivery fee, night surcharge, platform cut and rider fee follow D-059 by hand-computed reference', () => {
		const pickup = { lat: 31.27, lng: 72.32 };
		const at = (h: number) =>
			new Date(`2026-12-08T${String((h + 24 - 5) % 24).padStart(2, '0')}:30:00Z`); // PKT = UTC+5
		for (const [vehicle, km] of [
			['BIKE', 0],
			['BIKE', 2.37],
			['RICKSHAW', 5.1],
			['PICKUP', 12.8],
		] as const) {
			const rule = DEFAULT_DELIVERY_FEE_RULES[vehicle];
			const drop = { lat: 31.27, lng: 72.32 + km / 95.0 };
			const roadM = Math.round(haversineMeters(pickup, drop) * 1.3);
			for (const [hour, night] of [
				[12, false],
				[22, true],
				[3, true],
				[7, false],
			] as const) {
				let fee = Math.max(
					rule.minPaisa,
					Math.floor(rule.basePaisa + (roadM / 1000) * rule.perKmPaisa + 0.5),
				);
				if (night) fee += refBps(fee, rule.nightSurchargeBps);
				fee = refRupee(fee);
				const cut = refBps(fee, 1_500);
				const q = deliveryFee({ pickup, drop, rule, at: at(hour), bumpPaisa: 1_000 });
				expect(q, `${vehicle} ${km}km ${hour}h`).toMatchObject({
					isNight: night,
					feePaisa: fee,
					platformCutPaisa: cut,
					riderFeePaisa: fee - cut + 1_000,
				});
				expect(q.feePaisa % 100).toBe(0);
			}
		}
		expect(DEFAULT_DELIVERY_FEE_RULES.BIKE).toMatchObject({
			basePaisa: 8_000,
			perKmPaisa: 2_000,
			platformCutBps: 1_500,
		});
		expect(DEFAULT_DELIVERY_FEE_RULES.RICKSHAW).toMatchObject({
			basePaisa: 25_000,
			perKmPaisa: 4_000,
		});
		expect(DEFAULT_DELIVERY_FEE_RULES.PICKUP).toMatchObject({
			basePaisa: 80_000,
			perKmPaisa: 8_000,
		});
	});
});
