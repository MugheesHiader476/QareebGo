import { describe, expect, it } from 'vitest';
import { isShopOpenAt, pakistanClock, todaysHours, type ShopDay } from './shop-hours';

// 2026-11-18 is a Wednesday. 10:00 UTC = 15:00 in Pakistan.
const at = (pkTime: string, day = '2026-11-18') => new Date(`${day}T${pkTime}:00+05:00`);
const week = (opensAt: string, closesAt: string): ShopDay[] =>
	Array.from({ length: 7 }, (_, weekday) => ({ weekday, opensAt, closesAt, closed: false }));

describe('shop opening hours (D-056)', () => {
	it('reads the Pakistan clock', () => {
		expect(pakistanClock(new Date('2026-11-18T10:00:00Z'))).toEqual({
			weekday: 3,
			minutes: 15 * 60,
		});
		expect(pakistanClock(new Date('2026-11-18T20:30:00Z'))).toEqual({ weekday: 4, minutes: 90 });
	});

	it('open inside the hours, closed outside; closing time itself is closed', () => {
		const shop = { isOpen: true, hours: week('09:00', '21:00') };
		expect(isShopOpenAt(shop, at('08:59'))).toBe(false);
		expect(isShopOpenAt(shop, at('09:00'))).toBe(true);
		expect(isShopOpenAt(shop, at('20:59'))).toBe(true);
		expect(isShopOpenAt(shop, at('21:00'))).toBe(false);
	});

	it('the owner can pause orders at any time', () => {
		expect(isShopOpenAt({ isOpen: false, hours: week('00:00', '00:00') }, at('12:00'))).toBe(false);
	});

	it('no schedule set: open while not paused', () => {
		expect(isShopOpenAt({ isOpen: true, hours: [] }, at('03:00'))).toBe(true);
	});

	it('closed days and days without hours are closed', () => {
		const hours = week('09:00', '21:00').map((d) => (d.weekday === 3 ? { ...d, closed: true } : d));
		expect(isShopOpenAt({ isOpen: true, hours }, at('12:00'))).toBe(false);
		const onlySunday: ShopDay[] = [
			{ weekday: 0, opensAt: '09:00', closesAt: '17:00', closed: false },
		];
		expect(isShopOpenAt({ isOpen: true, hours: onlySunday }, at('12:00'))).toBe(false);
		expect(isShopOpenAt({ isOpen: true, hours: onlySunday }, at('12:00', '2026-11-22'))).toBe(true);
	});

	it('hours that run past midnight', () => {
		const shop = { isOpen: true, hours: week('18:00', '02:00') };
		expect(isShopOpenAt(shop, at('17:59'))).toBe(false);
		expect(isShopOpenAt(shop, at('23:30'))).toBe(true);
		expect(isShopOpenAt(shop, at('01:30'))).toBe(true);
		expect(isShopOpenAt(shop, at('02:00'))).toBe(false);
		// Tuesday night's hours carry into Wednesday morning even if Wednesday is closed.
		const hours = shop.hours.map((d) => (d.weekday === 3 ? { ...d, closed: true } : d));
		expect(isShopOpenAt({ isOpen: true, hours }, at('01:00'))).toBe(true);
		expect(isShopOpenAt({ isOpen: true, hours }, at('20:00'))).toBe(false);
	});

	it('same opening and closing time means open all day', () => {
		expect(isShopOpenAt({ isOpen: true, hours: week('00:00', '00:00') }, at('03:00'))).toBe(true);
	});

	it("today's hours for display", () => {
		expect(todaysHours(week('09:00', '21:00'), at('12:00'))).toBe('09:00–21:00');
		expect(todaysHours([], at('12:00'))).toBeNull();
		expect(
			todaysHours([{ weekday: 0, opensAt: null, closesAt: null, closed: true }], at('12:00')),
		).toBe('closed');
	});
});
