/**
 * Public catalog reads (docs/plan/06 §2 Catalog, 07): the category tree with product counts
 * (cached in Redis + ETag) and master-product search for "add product".
 */
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CategoryTreeResponse, CategoryView, MasterProductView } from '@qareebgo/shared';
import { searchKey } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { StorageService } from '../files/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { CategoryIndexService } from './category-index.service.js';

/** docs/plan/06: categories are cached 10 minutes. */
export const TREE_CACHE_SECONDS = 600;

type MasterRow = {
	id: string;
	categoryId: string;
	nameEn: string;
	nameUr: string | null;
	nameRoman: string | null;
	brand: string | null;
	unitLabel: string | null;
	barcode: string | null;
	sizeClass: 'S' | 'M' | 'L' | 'XL';
	weightGrams: number | null;
	defaultImageFileId: string | null;
};

@Injectable()
export class CatalogService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly categories: CategoryIndexService,
		private readonly storage: StorageService,
	) {}

	/** The tree as JSON text + its ETag, cached per catalog version and district. */
	async treeJson(districtId?: string): Promise<{ body: string; etag: string }> {
		const snapshot = await this.categories.get();
		// Only real, live districts get their own cached copy (random ids must not fill Redis).
		if (
			districtId &&
			!(await this.prisma.district.count({ where: { id: districtId, isLive: true } }))
		)
			throw AppError.notFound('DISTRICT_NOT_FOUND', 'This district is not on QareebGo.');
		const key = `catalog:tree:${snapshot.version}:${districtId ?? 'all'}`;
		const cached = await this.redis.client.get(key);
		const body = cached ?? JSON.stringify(await this.buildTree(snapshot.version, districtId));
		if (!cached) await this.redis.client.set(key, body, 'EX', TREE_CACHE_SECONDS);
		const etag = `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
		return { body, etag };
	}

	private async buildTree(version: string, districtId?: string): Promise<CategoryTreeResponse> {
		const snapshot = await this.categories.get();
		const counts = districtId
			? await this.liveProductCounts(districtId)
			: new Map<string, number>();
		const items: CategoryView[] = snapshot.categories.map((c) => {
			let productCount = 0;
			for (const [path, n] of counts) {
				if (path === c.path || path.startsWith(`${c.path}.`)) productCount += n;
			}
			return {
				id: c.id,
				parentId: c.parentId,
				slug: c.slug,
				path: c.path,
				level: c.level,
				nameEn: c.nameEn,
				nameUr: c.nameUr,
				nameRoman: c.nameRoman,
				iconKey: c.iconKey,
				sizeClass: c.sizeClass,
				requiresVehicle: c.requiresVehicle,
				isRestricted: c.isRestricted,
				sortOrder: c.sortOrder,
				productCount,
			};
		});
		return { version, items };
	}

	/** Products buyers can see right now, per leaf path. */
	private async liveProductCounts(districtId: string): Promise<Map<string, number>> {
		const rows = await this.prisma.$queryRaw<{ path: string; n: bigint }[]>`
			SELECT c.path, count(*) AS n
			FROM products p
			JOIN categories c ON c.id = p.category_id
			JOIN shops s ON s.id = p.shop_id
			WHERE p.district_id = ${districtId}::uuid AND p.status = 'ACTIVE'
			  AND p.deleted_at IS NULL AND s.status = 'ACTIVE'
			GROUP BY c.path`;
		return new Map(rows.map((r) => [r.path, Number(r.n)]));
	}

	/** Master catalog search: exact barcode, or name/brand text (trigram + full text), or a category list. */
	async searchMasterProducts(query: {
		q?: string;
		barcode?: string;
		categoryId?: string;
		limit: number;
		cursor?: string;
	}): Promise<{ items: MasterProductView[]; nextCursor: string | null }> {
		if (query.barcode) {
			const row = await this.prisma.masterProduct.findFirst({
				where: { barcode: query.barcode, isActive: true },
			});
			return { items: row ? await this.toViews([row]) : [], nextCursor: null };
		}
		if (query.q) {
			const ids = await this.findMasterIdsByText(query.q, query.limit, query.categoryId);
			const rows = await this.prisma.masterProduct.findMany({ where: { id: { in: ids } } });
			const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r) => r !== undefined);
			return { items: await this.toViews(ordered), nextCursor: null };
		}
		const rows = await this.prisma.masterProduct.findMany({
			where: {
				isActive: true,
				categoryId: query.categoryId,
				...(query.cursor ? { id: { gt: query.cursor } } : {}),
			},
			orderBy: { id: 'asc' },
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		return {
			items: await this.toViews(page),
			nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	/** Best master products for typed text, ranked by trigram similarity of the name. */
	async findMasterIdsByText(
		text: string,
		limit: number,
		categoryId?: string,
		minSimilarity = 0.25,
	) {
		const q = searchKey(text);
		if (!q) return [];
		const rows = await this.prisma.$queryRaw<{ id: string; score: number }[]>`
			SELECT id, greatest(similarity(name_en, ${q}), similarity(lower(coalesce(name_roman, '')), ${q}),
			                    similarity(coalesce(name_ur, ''), ${q})) AS score
			FROM master_products
			WHERE is_active
			  AND (${categoryId ?? null}::uuid IS NULL OR category_id = ${categoryId ?? null}::uuid)
			  AND (name_en % ${q} OR lower(coalesce(name_roman, '')) % ${q} OR coalesce(name_ur, '') % ${q}
			       OR search_tsv @@ plainto_tsquery('simple', ${q}))
			ORDER BY score DESC, id
			LIMIT ${limit}`;
		return rows.filter((r) => r.score >= minSimilarity || minSimilarity === 0).map((r) => r.id);
	}

	/** Similarity of the best name match, for the suggester's "is this a known item?" check. */
	async bestMasterMatch(text: string): Promise<{ id: string; score: number } | null> {
		const q = searchKey(text);
		if (!q) return null;
		const [row] = await this.prisma.$queryRaw<{ id: string; score: number }[]>`
			SELECT id, greatest(similarity(name_en, ${q}), similarity(lower(coalesce(name_roman, '')), ${q}),
			                    similarity(coalesce(name_ur, ''), ${q})) AS score
			FROM master_products
			WHERE is_active AND (name_en % ${q} OR lower(coalesce(name_roman, '')) % ${q} OR coalesce(name_ur, '') % ${q})
			ORDER BY score DESC, id
			LIMIT 1`;
		return row ?? null;
	}

	async masterView(id: string): Promise<MasterProductView | null> {
		const row = await this.prisma.masterProduct.findUnique({ where: { id } });
		return row ? ((await this.toViews([row]))[0] ?? null) : null;
	}

	async toViews(rows: readonly MasterRow[]): Promise<MasterProductView[]> {
		const imageUrls = await this.imageUrls(rows.map((r) => r.defaultImageFileId));
		return rows.map((r) => ({
			id: r.id,
			categoryId: r.categoryId,
			nameEn: r.nameEn,
			nameUr: r.nameUr,
			nameRoman: r.nameRoman,
			brand: r.brand,
			unitLabel: r.unitLabel,
			barcode: r.barcode,
			sizeClass: r.sizeClass,
			weightGrams: r.weightGrams,
			imageUrl: r.defaultImageFileId ? (imageUrls.get(r.defaultImageFileId) ?? null) : null,
		}));
	}

	/** Public URLs of READY product photos (medium size when available). */
	async imageUrls(fileIds: readonly (string | null)[]): Promise<Map<string, string>> {
		const ids = [...new Set(fileIds.filter((id): id is string => Boolean(id)))];
		if (!ids.length) return new Map();
		const files = await this.prisma.file.findMany({
			where: { id: { in: ids }, status: 'READY', bucket: 'public' },
			select: { id: true, key: true, variants: true },
		});
		return new Map(
			files.map((f) => {
				const variants = (f.variants as Record<string, string> | null) ?? {};
				return [f.id, this.storage.publicUrl(variants.medium ?? f.key)];
			}),
		);
	}
}
