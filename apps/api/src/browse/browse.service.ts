/**
 * Buyer browsing & search (task 3.1; docs/plan/07 §4, 06 §2).
 *
 *  - "Nearby" = ACTIVE shops whose delivery range (shops.max_delivery_km) covers the buyer's point,
 *    ordered by distance (PostGIS). Whether a shop is open now comes from its hours (D-056).
 *  - Lists and search show only ACTIVE products of open shops, in active categories.
 *  - Shop lists: open first, then the shop's rating score, then distance (D-099). Every shop that
 *    delivers to the buyer is listed; better-rated ones come first.
 *  - Search: FTS + trigram on product names ∪ products in categories the keyword scorer matches;
 *    rank = text × 0.4 + shop rating × 0.3 + in stock × 0.15 + nearness × 0.1 + popularity × 0.05
 *    (D-099). The same product from several shops is ordered by the shops' ratings. "Popular"
 *    lists put in-stock first, then better-rated shops. Price and nearest sorts keep their order
 *    and use the rating only to break ties.
 *  - Home and suggestions are cached 60 s in Redis per (rounded point, query).
 */
import { Injectable } from '@nestjs/common';
import {
	compareShopsForBuyer,
	type HomeResponse,
	isShopOpenAt,
	normaliseText,
	type ProductCard,
	type ProductDetail,
	type ProductListQuery,
	scoreText,
	type SearchSuggestResponse,
	type ShopCard,
	type ShopDay,
	type ShopDetail,
	shopRankScore,
	todaysHours,
} from '@qareebgo/shared';
import { foundOr404 } from '../auth/ownership.js';
import { CategoryIndexService } from '../catalog/category-index.service.js';
import { AppError } from '../common/app-error.js';
import { StorageService } from '../files/storage.service.js';
import { GeoService } from '../geo/geo.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { shopHoliday, shopHolidayView } from '../shops/shop-access.js';

type Point = { lat: number; lng: number };
type NearShop = ShopCard & { hours: ShopDay[]; maxDeliveryM: number };

const CACHE_SECONDS = 60;
/** At most this many shops are considered around one point (a district has far fewer). */
const MAX_NEARBY_SHOPS = 500;

const pointSql = (p: Point) =>
	Prisma.sql`ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography`;
const decodeOffset = (cursor?: string) => {
	const n = Number(cursor);
	return Number.isInteger(n) && n > 0 ? Math.min(n, 10_000) : 0;
};

@Injectable()
export class BrowseService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly categories: CategoryIndexService,
		private readonly geo: GeoService,
		private readonly storage: StorageService,
	) {}

	// ───────────────────────────── shops ─────────────────────────────

	/** ACTIVE shops that deliver to the point, nearest first, with open-now. */
	async nearbyShops(p: Point, onlyIds?: string[]): Promise<NearShop[]> {
		const rows = await this.prisma.$queryRaw<
			{
				id: string;
				name: string;
				name_ur: string | null;
				shop_type: string | null;
				is_open: boolean;
				rating_avg: Prisma.Decimal;
				rating_count: number;
				min_order_paisa: bigint;
				max_delivery_km: number;
				dist: number;
			}[]
		>`
			SELECT s.id, s.name, s.name_ur, s.shop_type, s.is_open, s.rating_avg, s.rating_count,
			       s.min_order_paisa, s.max_delivery_km, ST_Distance(s.location, ${pointSql(p)}) AS dist
			FROM shops s
			WHERE s.status = 'ACTIVE'
			  AND ST_DWithin(s.location, ${pointSql(p)}, s.max_delivery_km * 1000)
			  -- Holiday mode (D-098): hidden on its closed Pakistan days.
			  AND NOT (s.holiday_from IS NOT NULL
			           AND (now() AT TIME ZONE 'Asia/Karachi')::date BETWEEN s.holiday_from AND s.holiday_to)
			  ${onlyIds ? Prisma.sql`AND s.id = ANY(${onlyIds}::uuid[])` : Prisma.empty}
			ORDER BY dist
			LIMIT ${MAX_NEARBY_SHOPS}`;
		const hours = await this.hoursFor(rows.map((r) => r.id));
		const now = new Date();
		return rows.map((r) => {
			const days = hours.get(r.id) ?? [];
			return {
				id: r.id,
				name: r.name,
				nameUr: r.name_ur,
				shopType: r.shop_type,
				distanceM: Math.round(r.dist),
				isOpenNow: isShopOpenAt({ isOpen: r.is_open, hours: days }, now),
				todaysHours: todaysHours(days, now),
				ratingAvg: Number(r.rating_avg),
				ratingCount: r.rating_count,
				minOrderPaisa: Number(r.min_order_paisa),
				hours: days,
				maxDeliveryM: r.max_delivery_km * 1000,
			};
		});
	}

	private async hoursFor(shopIds: string[]): Promise<Map<string, ShopDay[]>> {
		if (!shopIds.length) return new Map();
		const rows = await this.prisma.shopHours.findMany({ where: { shopId: { in: shopIds } } });
		const map = new Map<string, ShopDay[]>();
		for (const r of rows) {
			map.set(r.shopId, [
				...(map.get(r.shopId) ?? []),
				{ weekday: r.weekday, opensAt: r.opensAt, closesAt: r.closesAt, closed: r.closed },
			]);
		}
		return map;
	}

	private toCard({ hours: _h, maxDeliveryM: _m, ...card }: NearShop): ShopCard {
		return card;
	}

	async shops(q: {
		lat: number;
		lng: number;
		categoryId?: string;
		limit: number;
		cursor?: string;
	}) {
		let shops = await this.nearbyShops(q);
		if (q.categoryId) {
			const leafIds = await this.leafIdsUnder(q.categoryId);
			const selling = await this.prisma.product.findMany({
				where: {
					shopId: { in: shops.map((s) => s.id) },
					categoryId: { in: leafIds },
					status: 'ACTIVE',
					deletedAt: null,
				},
				select: { shopId: true },
				distinct: ['shopId'],
			});
			const ids = new Set(selling.map((s) => s.shopId));
			shops = shops.filter((s) => ids.has(s.id));
		}
		// Open shops first, then better-rated, then nearer (D-099).
		shops.sort(compareShopsForBuyer);
		const offset = decodeOffset(q.cursor);
		const page = shops.slice(offset, offset + q.limit);
		return {
			items: page.map((s) => this.toCard(s)),
			nextCursor: offset + q.limit < shops.length ? String(offset + q.limit) : null,
		};
	}

	async shopDetail(id: string, p: Point): Promise<ShopDetail> {
		const shop = foundOr404(
			await this.prisma.shop.findFirst({ where: { id, status: 'ACTIVE' } }),
			'SHOP_NOT_FOUND',
		);
		const [distance] = await this.prisma.$queryRaw<{ dist: number }[]>`
			SELECT ST_Distance(location, ${pointSql(p)}) AS dist FROM shops WHERE id = ${id}::uuid`;
		const days = (await this.hoursFor([id])).get(id) ?? [];
		const snapshot = await this.categories.get();
		const used = await this.prisma.product.findMany({
			where: { shopId: id, status: 'ACTIVE', deletedAt: null },
			select: { categoryId: true },
			distinct: ['categoryId'],
		});
		const now = new Date();
		const distanceM = Math.round(distance?.dist ?? 0);
		return {
			id: shop.id,
			name: shop.name,
			nameUr: shop.nameUr,
			shopType: shop.shopType,
			distanceM,
			isOpenNow: isShopOpenAt(
				{ isOpen: shop.isOpen, hours: days, holiday: shopHoliday(shop) },
				now,
			),
			todaysHours: todaysHours(days, now),
			ratingAvg: Number(shop.ratingAvg),
			ratingCount: shop.ratingCount,
			minOrderPaisa: Number(shop.minOrderPaisa),
			landmarkText: shop.landmarkText,
			holiday: shopHolidayView(shop, now),
			deliveryMode: shop.deliveryMode,
			deliversHere: distanceM <= shop.maxDeliveryKm * 1000,
			hours: days.sort((a, b) => a.weekday - b.weekday),
			categories: used
				.map((u) => snapshot.byId.get(u.categoryId))
				.filter((c) => c !== undefined)
				.map((c) => ({ id: c.id, nameEn: c.nameEn, nameUr: c.nameUr })),
		};
	}

	// ───────────────────────────── products ─────────────────────────────

	private async leafIdsUnder(categoryId: string): Promise<string[]> {
		const snapshot = await this.categories.get();
		const root = snapshot.byId.get(categoryId);
		if (!root) return [];
		return snapshot.leaves
			.filter((l) => l.path === root.path || l.path.startsWith(`${root.path}.`))
			.map((l) => l.id);
	}

	/**
	 * The product search/list engine. `shops` = the shops whose products may appear (with their
	 * distance), already filtered to open ones for buyer lists.
	 */
	private async queryProducts(
		shops: NearShop[],
		opts: {
			categoryIds?: string[];
			q?: string;
			sort: ProductListQuery['sort'];
			limit: number;
			offset: number;
			inStockOnly?: boolean;
			minPricePaisa?: number;
			/** Exclusive upper bound. */
			maxPricePaisa?: number;
			excludeId?: string;
		},
	): Promise<{ cards: ProductCard[]; more: boolean }> {
		if (!shops.length) return { cards: [], more: false };
		const snapshot = await this.categories.get();
		const activeLeaves = snapshot.leaves.map((l) => l.id);
		const categoryFilter = opts.categoryIds ?? activeLeaves;
		if (!categoryFilter.length) return { cards: [], more: false };
		const shopIds = shops.map((s) => s.id);
		const shopDist = shops.map((s) => s.distanceM);
		const shopRank = shops.map((s) => shopRankScore(s));
		const text = opts.q ? normaliseText(opts.q) : null;
		// Categories the keyword scorer recognises in the query ("cheeni" → Sugar & gur).
		const textCats = opts.q
			? scoreText(snapshot.index, opts.q, 3)
					.filter((s) => s.confidence >= 0.2)
					.map((s) => s.categoryId)
			: [];
		const textScore = text
			? Prisma.sql`greatest(similarity(p.name, ${text}), similarity(coalesce(p.name_ur, ''), ${text}),
				ts_rank(p.search_tsv, plainto_tsquery('simple', ${text})),
				CASE WHEN p.category_id = ANY(${textCats}::uuid[]) THEN 0.5 ELSE 0 END)`
			: Prisma.sql`0`;
		const order =
			opts.sort === 'price_asc'
				? Prisma.sql`p.price_paisa ASC, sd.rank DESC, p.id`
				: opts.sort === 'price_desc'
					? Prisma.sql`p.price_paisa DESC, sd.rank DESC, p.id`
					: opts.sort === 'nearest'
						? Prisma.sql`sd.dist ASC, sd.rank DESC, p.sold_count DESC, p.id`
						: opts.sort === 'popular' || !text
							? Prisma.sql`p.in_stock DESC, sd.rank DESC, p.sold_count DESC, sd.dist ASC, p.id`
							: Prisma.sql`score DESC, sd.rank DESC, p.id`;
		const rows = await this.prisma.$queryRaw<{ id: string; dist: number }[]>`
			SELECT p.id, sd.dist,
				${textScore} * 0.4 + 0.3 * sd.rank + (CASE WHEN p.in_stock THEN 0.15 ELSE 0 END)
				+ 0.1 * (1 - least(sd.dist / 10000.0, 1))
				+ 0.05 * least(p.sold_count / 100.0, 1) AS score
			FROM products p
			JOIN unnest(${shopIds}::uuid[], ${shopDist}::int[], ${shopRank}::float8[])
			  AS sd(shop_id, dist, rank) ON sd.shop_id = p.shop_id
			WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL
			  AND p.category_id = ANY(${categoryFilter}::uuid[])
			  ${opts.inStockOnly ? Prisma.sql`AND p.in_stock` : Prisma.empty}
			  ${opts.minPricePaisa !== undefined ? Prisma.sql`AND p.price_paisa >= ${opts.minPricePaisa}` : Prisma.empty}
			  ${opts.maxPricePaisa !== undefined ? Prisma.sql`AND p.price_paisa < ${opts.maxPricePaisa}` : Prisma.empty}
			  ${opts.excludeId ? Prisma.sql`AND p.id <> ${opts.excludeId}::uuid` : Prisma.empty}
			  ${
					text
						? Prisma.sql`AND (p.search_tsv @@ plainto_tsquery('simple', ${text}) OR p.name % ${text}
							OR coalesce(p.name_ur, '') % ${text} OR p.category_id = ANY(${textCats}::uuid[]))`
						: Prisma.empty
				}
			ORDER BY ${order}
			LIMIT ${opts.limit + 1} OFFSET ${opts.offset}`;
		const page = rows.slice(0, opts.limit);
		return {
			cards: await this.cards(
				page.map((r) => r.id),
				shops,
			),
			more: rows.length > opts.limit,
		};
	}

	/** Product cards in the given order (photo thumb + shop summary). */
	private async cards(ids: string[], shops: NearShop[]): Promise<ProductCard[]> {
		if (!ids.length) return [];
		const products = await this.prisma.product.findMany({
			where: { id: { in: ids } },
			include: { images: { orderBy: { sortOrder: 'asc' }, take: 1, include: { file: true } } },
		});
		const byId = new Map(products.map((p) => [p.id, p]));
		const shopById = new Map(shops.map((s) => [s.id, s]));
		return ids
			.map((id) => byId.get(id))
			.filter((p) => p !== undefined)
			.map((p) => {
				const shop = shopById.get(p.shopId);
				const file = p.images[0]?.file;
				const variants = (file?.variants as Record<string, string> | null) ?? {};
				return {
					id: p.id,
					name: p.name,
					nameUr: p.nameUr,
					unitLabel: p.unitLabel,
					pricePaisa: Number(p.pricePaisa),
					compareAtPaisa: p.compareAtPaisa === null ? null : Number(p.compareAtPaisa),
					inStock: p.inStock,
					thumbUrl:
						file && file.status === 'READY' && file.bucket === 'public'
							? this.storage.publicUrl(variants.medium ?? file.key)
							: null,
					thumbSmallUrl:
						file && file.status === 'READY' && file.bucket === 'public'
							? this.storage.publicUrl(variants.thumb ?? variants.medium ?? file.key)
							: null,
					categoryId: p.categoryId,
					shop: {
						id: p.shopId,
						name: shop?.name ?? '',
						nameUr: shop?.nameUr ?? null,
						distanceM: shop?.distanceM ?? 0,
						isOpenNow: shop?.isOpenNow ?? false,
						ratingAvg: shop?.ratingAvg ?? 0,
						ratingCount: shop?.ratingCount ?? 0,
					},
				};
			});
	}

	async products(q: {
		lat: number;
		lng: number;
		categoryId?: string;
		shopId?: string;
		q?: string;
		sort: ProductListQuery['sort'];
		inStock?: 'true' | 'false';
		minPricePaisa?: number;
		maxPricePaisa?: number;
		limit: number;
		cursor?: string;
	}) {
		const offset = decodeOffset(q.cursor);
		// A shop's own page lists its products even while it is closed (ordering is disabled there).
		const shops = q.shopId
			? await this.nearbyShopOrAnyDistance(q.shopId, q)
			: (await this.nearbyShops(q)).filter((s) => s.isOpenNow);
		const categoryIds = q.categoryId ? await this.leafIdsUnder(q.categoryId) : undefined;
		const { cards, more } = await this.queryProducts(shops, {
			categoryIds,
			q: q.q,
			sort: q.sort,
			limit: q.limit,
			offset,
			inStockOnly: q.inStock === 'true',
			minPricePaisa: q.minPricePaisa,
			maxPricePaisa: q.maxPricePaisa,
		});
		return { items: cards, nextCursor: more ? String(offset + q.limit) : null };
	}

	/** One shop with its distance even if the buyer is outside its range (for its own page). */
	private async nearbyShopOrAnyDistance(shopId: string, p: Point): Promise<NearShop[]> {
		const near = await this.nearbyShops(p, [shopId]);
		if (near.length) return near;
		const shop = await this.prisma.shop.findFirst({ where: { id: shopId, status: 'ACTIVE' } });
		if (!shop) return [];
		const days = (await this.hoursFor([shopId])).get(shopId) ?? [];
		const [d] = await this.prisma.$queryRaw<{ dist: number }[]>`
			SELECT ST_Distance(location, ${pointSql(p)}) AS dist FROM shops WHERE id = ${shopId}::uuid`;
		const now = new Date();
		return [
			{
				id: shop.id,
				name: shop.name,
				nameUr: shop.nameUr,
				shopType: shop.shopType,
				distanceM: Math.round(d?.dist ?? 0),
				isOpenNow: isShopOpenAt(
					{ isOpen: shop.isOpen, hours: days, holiday: shopHoliday(shop) },
					now,
				),
				todaysHours: todaysHours(days, now),
				ratingAvg: Number(shop.ratingAvg),
				ratingCount: shop.ratingCount,
				minOrderPaisa: Number(shop.minOrderPaisa),
				hours: days,
				maxDeliveryM: shop.maxDeliveryKm * 1000,
			},
		];
	}

	async productDetail(id: string, p: Point): Promise<ProductDetail> {
		const product = foundOr404(
			await this.prisma.product.findFirst({
				where: { id, status: 'ACTIVE', deletedAt: null, shop: { status: 'ACTIVE' } },
				include: { images: { orderBy: { sortOrder: 'asc' }, include: { file: true } } },
			}),
			'PRODUCT_NOT_FOUND',
		);
		const snapshot = await this.categories.get();
		const category = snapshot.byId.get(product.categoryId);
		// Its category was switched off: buyers no longer see it.
		if (!category) throw AppError.notFound('PRODUCT_NOT_FOUND');
		const shops = await this.nearbyShopOrAnyDistance(product.shopId, p);
		const [card] = await this.cards([product.id], shops);
		const nearby = (await this.nearbyShops(p)).filter((s) => s.isOpenNow);
		const similar = await this.queryProducts(nearby, {
			categoryIds: [product.categoryId],
			sort: 'popular',
			limit: 6,
			offset: 0,
			inStockOnly: true,
			excludeId: product.id,
		});
		const images = product.images
			.filter((i) => i.file.status === 'READY' && i.file.bucket === 'public')
			.map((i) => {
				const variants = (i.file.variants as Record<string, string> | null) ?? {};
				return this.storage.publicUrl(variants.large ?? i.file.key);
			});
		return {
			...(card as ProductCard),
			description: product.description,
			images,
			categoryNameEn: category.nameEn,
			categoryNameUr: category.nameUr,
			similar: similar.cards,
		};
	}

	// ───────────────────────────── home & search ─────────────────────────────

	private cacheKey(kind: string, p: Point, extra = '') {
		return `browse:${kind}:${p.lat.toFixed(3)}:${p.lng.toFixed(3)}:${extra}`;
	}

	private async cached<T>(key: string, build: () => Promise<T>): Promise<T> {
		const hit = await this.redis.client.get(key);
		if (hit) return JSON.parse(hit) as T;
		const value = await build();
		await this.redis.client.set(key, JSON.stringify(value), 'EX', CACHE_SECONDS);
		return value;
	}

	home(p: Point): Promise<HomeResponse> {
		return this.cached(this.cacheKey('home', p), async () => {
			const place = await this.geo.resolve(p.lat, p.lng);
			const shops = await this.nearbyShops(p);
			shops.sort(compareShopsForBuyer);
			const popular = await this.queryProducts(
				shops.filter((s) => s.isOpenNow),
				{ sort: 'popular', limit: 20, offset: 0, inStockOnly: true },
			);
			return {
				district: place.district,
				shops: shops.slice(0, 10).map((s) => this.toCard(s)),
				popular: popular.cards,
			};
		});
	}

	suggest(p: Point, q: string): Promise<SearchSuggestResponse> {
		const key = normaliseText(q).slice(0, 80);
		return this.cached(this.cacheKey('suggest', p, key), async () => {
			const snapshot = await this.categories.get();
			const nearby = await this.nearbyShops(p);
			const open = nearby.filter((s) => s.isOpenNow);
			const products = await this.queryProducts(open, {
				q,
				sort: 'relevance',
				limit: 8,
				offset: 0,
			});
			const categories = scoreText(snapshot.index, q, 4)
				.map((s) => snapshot.byId.get(s.categoryId))
				.filter((c) => c !== undefined)
				.map((c) => ({ id: c.id, nameEn: c.nameEn, nameUr: c.nameUr }));
			const shops = nearby
				.filter((s) => `${normaliseText(s.name)} ${normaliseText(s.nameUr ?? '')}`.includes(key))
				.sort(compareShopsForBuyer)
				.slice(0, 4)
				.map((s) => this.toCard(s));
			return { products: products.cards, categories, shops };
		});
	}
}
