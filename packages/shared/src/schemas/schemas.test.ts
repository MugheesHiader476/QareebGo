import { describe, expect, it } from 'vitest';
import { OrderStatus, VehicleClass } from '../enums';
import { interpolate, isRtl, localize } from '../i18n';
import {
	apiErrorSchema,
	bpsSchema,
	cnicSchema,
	latLngSchema,
	paginatedSchema,
	paginationQuerySchema,
	paisaSchema,
	pkMobileSchema,
} from './common';
import { z } from 'zod';

describe('common schemas', () => {
	it('pkMobileSchema normalises valid numbers and explains bad ones', () => {
		expect(pkMobileSchema.parse('0300 1234567')).toBe('+923001234567');
		const bad = pkMobileSchema.safeParse('12345');
		expect(bad.success).toBe(false);
		expect(bad.error?.issues[0]?.message).toMatch(/Pakistani mobile/);
	});
	it('cnicSchema', () => {
		expect(cnicSchema.parse('35202-1234567-3')).toBe('3520212345673');
		expect(cnicSchema.safeParse('123').success).toBe(false);
	});
	it('paisa and bps', () => {
		expect(paisaSchema.safeParse(1_250).success).toBe(true);
		expect(paisaSchema.safeParse(12.5).success).toBe(false);
		expect(paisaSchema.safeParse(-1).success).toBe(false);
		expect(bpsSchema.safeParse(10_001).success).toBe(false);
	});
	it('latLng', () => {
		expect(latLngSchema.safeParse({ lat: 31.5, lng: 74.3 }).success).toBe(true);
		expect(latLngSchema.safeParse({ lat: 200, lng: 74.3 }).success).toBe(false);
	});
	it('pagination defaults and limits', () => {
		expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
		expect(paginationQuerySchema.parse({ limit: '10', cursor: 'abc' })).toEqual({
			limit: 10,
			cursor: 'abc',
		});
		expect(paginationQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
	});
	it('paginated wrapper and error body', () => {
		const page = paginatedSchema(z.object({ id: z.string() }));
		expect(page.parse({ items: [{ id: 'a' }], nextCursor: null }).items).toHaveLength(1);
		expect(
			apiErrorSchema.safeParse({ error: { code: 'ORDER_NOT_CANCELLABLE', message: 'Too late' } })
				.success,
		).toBe(true);
	});
	it('enum schemas reject unknown values', () => {
		expect(OrderStatus.schema.safeParse('PLACED').success).toBe(true);
		expect(OrderStatus.schema.safeParse('SHIPPED').success).toBe(false);
		expect(VehicleClass.values).toEqual(['BIKE', 'RICKSHAW', 'PICKUP']);
	});
});

describe('i18n helpers', () => {
	it('Urdu is right-to-left', () => {
		expect(isRtl('ur')).toBe(true);
		expect(isRtl('en')).toBe(false);
	});
	it('localize falls back to the other language', () => {
		expect(localize({ ur: 'چینی', en: 'Sugar' }, 'ur')).toBe('چینی');
		expect(localize({ ur: '', en: 'Sugar' }, 'ur')).toBe('Sugar');
		expect(localize({ ur: 'چینی', en: '' }, 'en')).toBe('چینی');
	});
	it('interpolate fills placeholders', () => {
		expect(
			interpolate('New order! {{orderNo}} — Rs {{ total }}', { orderNo: 'QG-1', total: 250 }),
		).toBe('New order! QG-1 — Rs 250');
		expect(interpolate('Hi {{name}}', {})).toBe('Hi {{name}}');
	});
});
