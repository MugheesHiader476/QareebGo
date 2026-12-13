/**
 * The caller's own shop, read from the DATABASE — not from token capabilities, which can be up to
 * 15 minutes old (a shop approved or suspended a minute ago must count immediately).
 */
import { type ShopHoliday, type ShopHolidayView, holidayNotOver } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import type { AuthUser } from '../auth/auth-context.js';
import type { Db } from '../prisma/prisma.service.js';

export async function findMyShop(db: Db, user: Pick<AuthUser, 'id'>) {
	return db.shop.findUnique({ where: { ownerUserId: user.id } });
}

/** Throws 404 SHOP_NOT_FOUND (no shop) or 403 SHOP_NOT_ACTIVE (not approved / suspended). */
export async function requireActiveShop(db: Db, user: Pick<AuthUser, 'id'>) {
	const shop = await findMyShop(db, user);
	if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
	if (shop.status !== 'ACTIVE')
		throw AppError.forbidden(
			'SHOP_NOT_ACTIVE',
			shop.status === 'PENDING_VERIFICATION'
				? 'Your shop is still being verified. You can add products after approval.'
				: 'Your shop is not active. Please contact support.',
		);
	return shop;
}

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** The shop's holiday dates as Pakistan calendar dates (D-098), for the shared open-now rule. */
export function shopHoliday(shop: {
	holidayFrom: Date | null;
	holidayTo: Date | null;
}): ShopHoliday {
	return { from: isoDay(shop.holidayFrom), to: isoDay(shop.holidayTo) };
}

/** The holiday for display while it is not over yet (running or still to come), else null. */
export function shopHolidayView(
	shop: { holidayFrom: Date | null; holidayTo: Date | null; holidayNote: string | null },
	at: Date,
): ShopHolidayView | null {
	const h = shopHoliday(shop);
	if (!h.from || !h.to || !holidayNotOver(h, at)) return null;
	return { from: h.from, to: h.to, note: shop.holidayNote };
}
