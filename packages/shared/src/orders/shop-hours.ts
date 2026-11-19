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

export function isShopOpenAt(
	shop: { isOpen: boolean; hours: readonly ShopDay[] },
	at: Date,
): boolean {
	if (!shop.isOpen) return false;
	if (shop.hours.length === 0) return true;
	const { weekday, minutes } = pakistanClock(at);
	const today = shop.hours.find((d) => d.weekday === weekday);
	const yesterday = shop.hours.find((d) => d.weekday === (weekday + 6) % 7);
	return dayCovers(today, minutes, 'same') || dayCovers(yesterday, minutes, 'spill');
}

/** Today's hours as "09:00–21:00", "closed" or null (no schedule), for display. */
export function todaysHours(hours: readonly ShopDay[], at: Date): string | null {
	if (hours.length === 0) return null;
	const day = hours.find((d) => d.weekday === pakistanClock(at).weekday);
	if (!day || day.closed || !day.opensAt || !day.closesAt) return 'closed';
	return `${day.opensAt}–${day.closesAt}`;
}
