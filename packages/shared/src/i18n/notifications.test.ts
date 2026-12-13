import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TEMPLATES, renderNotification } from './notifications';

const placeholders = (text: string) =>
	[...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe('notification templates', () => {
	it('every template exists in Urdu and English with the same placeholders', () => {
		for (const [key, t] of Object.entries(NOTIFICATION_TEMPLATES)) {
			for (const part of [t.title, t.body]) {
				expect(part.ur.trim(), key).not.toBe('');
				expect(part.en.trim(), key).not.toBe('');
				expect(/[؀-ۿ]/.test(part.ur), `${key} Urdu text`).toBe(true);
				expect(placeholders(part.ur), key).toEqual(placeholders(part.en));
			}
		}
	});

	it('fills in values in the chosen language', () => {
		expect(
			renderNotification('orderPlacedShop', 'en', { orderNo: 'QG-1', count: 3, total: 'Rs 1,200' }),
		).toEqual({
			title: 'New order! QG-1',
			body: '3 items — Rs 1,200. Accept within 5 minutes',
		});
		expect(
			renderNotification('orderPlacedShop', 'ur', { orderNo: 'QG-1', count: 3, total: 'Rs 1,200' })
				.title,
		).toBe('نیا آرڈر! QG-1');
	});

	it('a reason given in both languages is read in the reader’s language (D-101)', () => {
		const why = { en: 'The shop could not accept.', ur: 'دکان آرڈر قبول نہیں کر سکی۔' };
		expect(renderNotification('orderRejectedBuyer', 'en', { orderNo: 'QG-1', why }).body).toBe(
			'Order QG-1: The shop could not accept.',
		);
		expect(renderNotification('orderRejectedBuyer', 'ur', { orderNo: 'QG-1', why }).body).toBe(
			'آرڈر QG-1: دکان آرڈر قبول نہیں کر سکی۔',
		);
	});
});
