import { describe, expect, it } from 'vitest';
import { productListQuery, searchSuggestQuery } from './browse';
import {
	acceptOrderBody,
	deliveredBody,
	idempotencyKeySchema,
	placeOrderBody,
	quoteBody,
	shopSettingsBody,
} from './orders';

const id = '01a1dd00-0000-7000-8000-000000000001';
const id2 = '01a1dd00-0000-7000-8000-000000000002';

describe('checkout contracts', () => {
	it('a basket lists each product once, 1–99 each, and never carries prices', () => {
		expect(
			quoteBody.safeParse({ shopId: id, addressId: id, items: [{ productId: id, quantity: 2 }] })
				.success,
		).toBe(true);
		expect(
			quoteBody.safeParse({
				shopId: id,
				addressId: id,
				items: [
					{ productId: id, quantity: 1 },
					{ productId: id, quantity: 1 },
				],
			}).success,
		).toBe(false);
		expect(
			quoteBody.safeParse({ shopId: id, addressId: id, items: [{ productId: id2, quantity: 100 }] })
				.success,
		).toBe(false);
		expect(
			quoteBody.safeParse({
				shopId: id,
				addressId: id,
				items: [{ productId: id2, quantity: 1, pricePaisa: 1 }],
			}).success,
		).toBe(false);
		expect(quoteBody.safeParse({ shopId: id, addressId: id, items: [] }).success).toBe(false);
	});

	it('orders are Cash on Delivery with a well-formed Idempotency-Key', () => {
		expect(placeOrderBody.safeParse({ quoteId: id, paymentMethod: 'CARD' }).success).toBe(false);
		expect(idempotencyKeySchema.safeParse('abc').success).toBe(false);
		expect(idempotencyKeySchema.safeParse('a1b2c3d4-e5f6-7890-abcd').success).toBe(true);
		expect(idempotencyKeySchema.safeParse('has space in it 123456').success).toBe(false);
	});

	it('shop answers: packing time 5–240 minutes, delivery code 4 digits', () => {
		expect(acceptOrderBody.safeParse({ prepMinutes: 4 }).success).toBe(false);
		expect(acceptOrderBody.safeParse({ prepMinutes: 30 }).success).toBe(true);
		expect(deliveredBody.safeParse({ code: '123' }).success).toBe(false);
		expect(deliveredBody.safeParse({ code: '0042' }).success).toBe(true);
	});

	it('shop settings: hours per day once, closed days need no times, something must change', () => {
		expect(shopSettingsBody.safeParse({}).success).toBe(false);
		expect(shopSettingsBody.safeParse({ isOpen: false }).success).toBe(true);
		expect(
			shopSettingsBody.safeParse({
				hours: [
					{ weekday: 1, opensAt: '09:00', closesAt: '21:00' },
					{ weekday: 0, opensAt: null, closesAt: null, closed: true },
				],
			}).success,
		).toBe(true);
		expect(
			shopSettingsBody.safeParse({ hours: [{ weekday: 1, opensAt: '09:00', closesAt: null }] })
				.success,
		).toBe(false);
		expect(
			shopSettingsBody.safeParse({
				hours: [
					{ weekday: 1, opensAt: '09:00', closesAt: '21:00' },
					{ weekday: 1, opensAt: '10:00', closesAt: '20:00' },
				],
			}).success,
		).toBe(false);
	});
});

describe('browse contracts', () => {
	it('location comes as numbers from the query string; sort defaults to relevance', () => {
		expect(productListQuery.parse({ lat: '31.27', lng: '72.31' })).toMatchObject({
			lat: 31.27,
			lng: 72.31,
			sort: 'relevance',
			limit: 20,
		});
		expect(productListQuery.safeParse({ lat: '95', lng: '72' }).success).toBe(false);
		expect(searchSuggestQuery.safeParse({ lat: '31', lng: '72', q: '' }).success).toBe(false);
	});
});
