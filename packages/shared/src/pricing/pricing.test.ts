import { describe, expect, it } from 'vitest';
import { haversineMeters, isValidLatLng } from '../geo/haversine';
import { MoneyError } from '../money/paisa';
import { DEFAULT_DELIVERY_FEE_RULES, deliveryFee, isNightTime, pakistanHour } from './delivery-fee';
import { canCarry, maxVehicle, requiredVehicle, totalWeightKg } from './vehicle';

// Two points ~4 km apart in a district town (roughly north–south).
const shop = { lat: 32.0, lng: 72.0 };
const buyer4km = { lat: 32.036, lng: 72.0 };
const noonPKT = new Date('2027-03-15T07:00:00Z'); // 12:00 in Pakistan
const nightPKT = new Date('2027-03-15T17:30:00Z'); // 22:30 in Pakistan

describe('haversine', () => {
	it('measures ~4 km between the test points', () => {
		expect(haversineMeters(shop, buyer4km)).toBeGreaterThan(3_950);
		expect(haversineMeters(shop, buyer4km)).toBeLessThan(4_050);
	});
	it('is zero for the same point', () => expect(haversineMeters(shop, shop)).toBe(0));
	it('rejects invalid coordinates', () => {
		expect(isValidLatLng({ lat: 91, lng: 0 })).toBe(false);
		expect(() => haversineMeters({ lat: Number.NaN, lng: 0 }, shop)).toThrow(RangeError);
	});
});

describe('Pakistan time', () => {
	it('is UTC+5', () => {
		expect(pakistanHour(noonPKT)).toBe(12);
		expect(pakistanHour(new Date('2027-03-15T20:00:00Z'))).toBe(1);
	});
	it.each([
		['2027-03-15T15:59:00Z', false], // 20:59
		['2027-03-15T16:00:00Z', true], // 21:00
		['2027-03-15T01:59:00Z', true], // 06:59
		['2027-03-15T02:00:00Z', false], // 07:00
	])('%s night=%s', (iso, night) => expect(isNightTime(new Date(iso))).toBe(night));
});

describe('deliveryFee', () => {
	it('bike, ~4 km, daytime: Rs 80 + 5.2 road-km × Rs 20 ≈ Rs 184', () => {
		const quote = deliveryFee({
			pickup: shop,
			drop: buyer4km,
			rule: DEFAULT_DELIVERY_FEE_RULES.BIKE,
			at: noonPKT,
		});
		expect(quote.isNight).toBe(false);
		expect(quote.roadMeters).toBe(Math.round(quote.straightLineMeters * 1.3));
		expect(quote.feePaisa).toBe(18_400);
		expect(quote.platformCutPaisa).toBe(2_760); // 15 %
		expect(quote.riderFeePaisa).toBe(15_640);
		expect(quote.feePaisa % 100).toBe(0); // whole rupees for cash
	});

	it('adds the night surcharge (20 %) and the shop bump goes to the rider', () => {
		const quote = deliveryFee({
			pickup: shop,
			drop: buyer4km,
			rule: DEFAULT_DELIVERY_FEE_RULES.BIKE,
			at: nightPKT,
			bumpPaisa: 5_000,
		});
		expect(quote.isNight).toBe(true);
		expect(quote.feePaisa).toBe(22_100); // 18,400 × 1.2 = 22,080 → Rs 221
		expect(quote.riderFeePaisa).toBe(22_100 - 3_315 + 5_000);
	});

	it('charges the minimum for very short trips', () => {
		const quote = deliveryFee({
			pickup: shop,
			drop: shop,
			rule: DEFAULT_DELIVERY_FEE_RULES.PICKUP,
			at: noonPKT,
		});
		expect(quote.feePaisa).toBe(80_000);
	});

	it('free kilometres are not charged', () => {
		const rule = { ...DEFAULT_DELIVERY_FEE_RULES.BIKE, freeKm: 10 };
		expect(deliveryFee({ pickup: shop, drop: buyer4km, rule, at: noonPKT }).feePaisa).toBe(8_000);
	});

	it('custom road factor', () => {
		const quote = deliveryFee({
			pickup: shop,
			drop: buyer4km,
			rule: DEFAULT_DELIVERY_FEE_RULES.RICKSHAW,
			at: noonPKT,
			roadFactor: 1,
		});
		expect(quote.roadMeters).toBe(quote.straightLineMeters);
	});

	it('rejects bad inputs', () => {
		const base = {
			pickup: shop,
			drop: buyer4km,
			rule: DEFAULT_DELIVERY_FEE_RULES.BIKE,
			at: noonPKT,
		};
		expect(() => deliveryFee({ ...base, bumpPaisa: -1 })).toThrow(MoneyError);
		expect(() => deliveryFee({ ...base, bumpPaisa: 1.5 })).toThrow(MoneyError);
		expect(() => deliveryFee({ ...base, roadFactor: 0.5 })).toThrow(RangeError);
		expect(() => deliveryFee({ ...base, rule: { ...base.rule, freeKm: -1 } })).toThrow(RangeError);
		expect(() => deliveryFee({ ...base, rule: { ...base.rule, perKmPaisa: -5 } })).toThrow(
			MoneyError,
		);
	});
});

describe('requiredVehicle', () => {
	it('small items go by bike', () => {
		expect(
			requiredVehicle([
				{ sizeClass: 'S', quantity: 3 },
				{ sizeClass: 'M', quantity: 1 },
			]),
		).toBe('BIKE');
	});
	it('a washing machine (L) needs a loader rickshaw', () => {
		expect(requiredVehicle([{ sizeClass: 'L', quantity: 1 }])).toBe('RICKSHAW');
	});
	it('a freezer (XL) needs a pickup', () => {
		expect(requiredVehicle([{ sizeClass: 'XL', quantity: 1 }])).toBe('PICKUP');
	});
	it('heavy small items move up by weight: 2 × 10 kg flour → rickshaw; 7 × 50 kg fertiliser → pickup', () => {
		expect(requiredVehicle([{ sizeClass: 'M', weightGrams: 10_000, quantity: 2 }])).toBe(
			'RICKSHAW',
		);
		expect(requiredVehicle([{ sizeClass: 'L', weightGrams: 50_000, quantity: 7 }])).toBe('PICKUP');
	});
	it("a category's required vehicle applies (LPG cylinder never by bike)", () => {
		expect(requiredVehicle([{ sizeClass: 'M', quantity: 1, requiresVehicle: 'RICKSHAW' }])).toBe(
			'RICKSHAW',
		);
	});
	it('the shop may upgrade but never downgrade', () => {
		expect(requiredVehicle([{ sizeClass: 'S', quantity: 1 }], 'PICKUP')).toBe('PICKUP');
		expect(requiredVehicle([{ sizeClass: 'XL', quantity: 1 }], 'BIKE')).toBe('PICKUP');
	});
	it('rejects an empty parcel', () => expect(() => requiredVehicle([])).toThrow(RangeError));
	it('helpers', () => {
		expect(
			totalWeightKg([
				{ sizeClass: 'S', weightGrams: 500, quantity: 3 },
				{ sizeClass: 'S', quantity: 1 },
			]),
		).toBe(1.5);
		expect(maxVehicle('BIKE', 'PICKUP')).toBe('PICKUP');
		expect(canCarry('PICKUP', 'BIKE')).toBe(true);
		expect(canCarry('BIKE', 'RICKSHAW')).toBe(false);
	});
});
