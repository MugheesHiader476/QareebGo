/**
 * When a shop takes orders (owner decision D-056): inside the working hours the owner set, and
 * only while the owner has not paused orders. Times are Pakistan time (Asia/Karachi, UTC+5).
 * A day can run past midnight (opens 18:00, closes 02:00). No hours set → open while not paused.
 */

export type ShopDay = {
	/** 0 = Sunday … 6 = Saturday. */
	weekday: number;
	opensAt: string | null;
	closesAt: string | null;
	closed: boolean;
};

const PK_OFFSET_MINUTES = 5 * 60;

/** Pakistan weekday and minutes since midnight for an instant. */
export function pakistanClock(at: Date): { weekday: number; minutes: number } {
	const local = new Date(at.getTime() + PK_OFFSET_MINUTES * 60_000);
	return { weekday: local.getUTCDay(), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

const toMinutes = (hhmm: string) => {
	const [h, m] = hhmm.split(':').map(Number);
	return (h ?? 0) * 60 + (m ?? 0);
};

function dayCovers(day: ShopDay | undefined, minutes: number, part: 'same' | 'spill'): boolean {
	if (!day || day.closed || !day.opensAt || !day.closesAt) return false;
	const open = toMinutes(day.opensAt);
	const close = toMinutes(day.closesAt);
	if (open === close) return part === 'same'; // open all day
	if (open < close) return part === 'same' && minutes >= open && minutes < close;
	// Runs past midnight: the evening part belongs to this day, the early-morning part to the next.
	return part === 'same' ? minutes >= open : minutes < close;
}

/** Pakistan calendar date (YYYY-MM-DD) for an instant. */
export function pakistanDate(at: Date): string {
	return new Date(at.getTime() + PK_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/**
 * Holiday mode (D-098): closed from `from` to `to`, both Pakistan calendar dates and inclusive.
 * Missing dates = no holiday.
 */
export type ShopHoliday = { from: string | null; to: string | null };

export function isOnHolidayAt(holiday: ShopHoliday | null | undefined, at: Date): boolean {
	if (!holiday?.from || !holiday.to) return false;
	const today = pakistanDate(at);
	return today >= holiday.from && today <= holiday.to;
}

/** The holiday is still to come or running (not over yet). */
export function holidayNotOver(holiday: ShopHoliday | null | undefined, at: Date): boolean {
	return !!holiday?.from && !!holiday.to && pakistanDate(at) <= holiday.to;
}

export function isShopOpenAt(
	shop: { isOpen: boolean; hours: readonly ShopDay[]; holiday?: ShopHoliday | null },
	at: Date,
): boolean {
	if (!shop.isOpen) return false;
	if (isOnHolidayAt(shop.holiday, at)) return false;
	if (shop.hours.length === 0) return true;
	const { weekday, minutes } = pakistanClock(at);
	const today = shop.hours.find((d) => d.weekday === weekday);
	const yesterday = shop.hours.find((d) => d.weekday === (weekday + 6) % 7);
	// After-midnight hours belong to yesterday's shift: closed if yesterday was a holiday day.
	const yesterdayOff = isOnHolidayAt(shop.holiday, new Date(at.getTime() - 86_400_000));
	return (
		dayCovers(today, minutes, 'same') || (!yesterdayOff && dayCovers(yesterday, minutes, 'spill'))
	);
}

/** Today's hours as "09:00–21:00", "closed" or null (no schedule), for display. */
export function todaysHours(hours: readonly ShopDay[], at: Date): string | null {
	if (hours.length === 0) return null;
	const day = hours.find((d) => d.weekday === pakistanClock(at).weekday);
	if (!day || day.closed || !day.opensAt || !day.closesAt) return 'closed';
	return `${day.opensAt}–${day.closesAt}`;
}
