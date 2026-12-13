/**
 * Buyer browsing & search (docs/plan/06 §2 Catalog & browsing, 07 §4, 10 §3.2). All public;
 * the buyer's GPS point (from the saved address) decides which shops can deliver and the distance.
 */
import { z } from 'zod';
import { paginatedSchema } from '../schemas/common';
import { shopHolidayView } from './shops';

const point = {
	lat: z.coerce.number().min(-90).max(90),
	lng: z.coerce.number().min(-180).max(180),
};

export const shopCard = z.object({
	id: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	shopType: z.string().nullable(),
	distanceM: z.number().int(),
	isOpenNow: z.boolean(),
	/** "09:00–21:00", "closed", or null when the shop set no hours. */
	todaysHours: z.string().nullable(),
	ratingAvg: z.number(),
	ratingCount: z.number().int(),
	minOrderPaisa: z.number().int(),
});
export type ShopCard = z.infer<typeof shopCard>;

export const productCard = z.object({
	id: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	unitLabel: z.string().nullable(),
	pricePaisa: z.number().int(),
	compareAtPaisa: z.number().int().nullable(),
	inStock: z.boolean(),
	thumbUrl: z.url().nullable(),
	/** The 200 px photo, for "Save data" mode (doc 18 §2.4, D-107). */
	thumbSmallUrl: z.url().nullable().default(null),
	categoryId: z.uuid(),
	shop: z.object({
		id: z.uuid(),
		name: z.string(),
		nameUr: z.string().nullable(),
		distanceM: z.number().int(),
		isOpenNow: z.boolean(),
		/** The shop's average stars (0 = no reviews yet) and how many reviews (D-099). */
		ratingAvg: z.number(),
		ratingCount: z.number().int(),
	}),
});
export type ProductCard = z.infer<typeof productCard>;

export const homeQuery = z.object(point).strict();
export const homeResponse = z.object({
	district: z.object({ id: z.uuid(), nameEn: z.string(), nameUr: z.string() }).nullable(),
	/** Nearby shops that deliver here, open ones first. */
	shops: z.array(shopCard),
	/** Popular in-stock products from open shops nearby. */
	popular: z.array(productCard),
});
export type HomeResponse = z.infer<typeof homeResponse>;

export const shopListQuery = z
	.object({
		...point,
		categoryId: z.uuid().optional(),
		limit: z.coerce.number().int().min(1).max(50).default(20),
		cursor: z.string().max(20).optional(),
	})
	.strict();
export const shopListPage = paginatedSchema(shopCard);

export const PRODUCT_SORTS = [
	'relevance',
	'nearest',
	'price_asc',
	'price_desc',
	'popular',
] as const;

export const productListQuery = z
	.object({
		...point,
		categoryId: z.uuid().optional(),
		shopId: z.uuid().optional(),
		q: z.string().trim().min(1).max(80).optional(),
		sort: z.enum(PRODUCT_SORTS).default('relevance'),
		/** Buyer filters (doc 18 §2.2, D-104): only items in stock; price range in paisa. */
		inStock: z.enum(['true', 'false']).optional(),
		minPricePaisa: z.coerce.number().int().min(0).max(100_000_000).optional(),
		maxPricePaisa: z.coerce.number().int().min(0).max(100_000_000).optional(),
		limit: z.coerce.number().int().min(1).max(50).default(20),
		cursor: z.string().max(20).optional(),
	})
	.strict()
	.refine(
		(q) =>
			q.minPricePaisa === undefined ||
			q.maxPricePaisa === undefined ||
			q.minPricePaisa <= q.maxPricePaisa,
		{
			message: 'minPricePaisa must not be above maxPricePaisa',
			path: ['minPricePaisa'],
		},
	);
export type ProductListQuery = z.input<typeof productListQuery>;

/** Price filter chips on product lists (paisa; `max` exclusive). Village prices: most items are under Rs 2,000. */
export const PRICE_BANDS = [
	{ key: 'under100', min: 0, max: 10_000 },
	{ key: '100to500', min: 10_000, max: 50_000 },
	{ key: '500to2000', min: 50_000, max: 200_000 },
	{ key: 'over2000', min: 200_000, max: null },
] as const;
export type PriceBandKey = (typeof PRICE_BANDS)[number]['key'];
export const productListPage = paginatedSchema(productCard);

export const pointQuery = z.object(point).strict();

export const shopDetail = shopCard.extend({
	landmarkText: z.string().nullable(),
	deliveryMode: z.enum(['PLATFORM', 'SELF', 'BOTH']),
	/** True if the buyer's point is within the shop's delivery range. */
	deliversHere: z.boolean(),
	/** Holiday not over yet, for the "Closed for Eid, back on …" banner (D-098). */
	holiday: shopHolidayView.nullable(),
	hours: z.array(
		z.object({
			weekday: z.number().int(),
			opensAt: z.string().nullable(),
			closesAt: z.string().nullable(),
			closed: z.boolean(),
		}),
	),
	/** Leaf categories the shop sells (for the shop page chips). */
	categories: z.array(z.object({ id: z.uuid(), nameEn: z.string(), nameUr: z.string() })),
});
export type ShopDetail = z.infer<typeof shopDetail>;

export const productDetail = productCard.extend({
	description: z.string().nullable(),
	images: z.array(z.url()),
	categoryNameEn: z.string(),
	categoryNameUr: z.string(),
	similar: z.array(productCard),
});
export type ProductDetail = z.infer<typeof productDetail>;

export const searchSuggestQuery = z
	.object({ ...point, q: z.string().trim().min(1).max(80) })
	.strict();
export const searchSuggestResponse = z.object({
	products: z.array(productCard),
	categories: z.array(z.object({ id: z.uuid(), nameEn: z.string(), nameUr: z.string() })),
	shops: z.array(shopCard),
});
export type SearchSuggestResponse = z.infer<typeof searchSuggestResponse>;
