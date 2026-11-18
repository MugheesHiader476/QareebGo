/**
 * Shop products (task 2.7; docs/plan/07 §3, 06 §2) and staff moderation (task 2.9).
 *
 *  - Only APPROVED shops can add or change products (checked in the database).
 *  - Every query is scoped to the caller's shop: someone else's product is 404.
 *  - Prohibited words → blocked (422). Restricted category → PENDING_REVIEW until staff approve.
 *  - Price far from the usual price of the same master item → flagged for staff, still listed.
 */
import { Injectable } from '@nestjs/common';
import {
	type createProductBody,
	findProhibited,
	isPriceOutlier,
	median,
	PRICE_OUTLIER_MIN_SAMPLES,
	type ProductView,
	type ReviewQueueItem,
	type updateProductBody,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { SuggestService } from '../catalog/suggest.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../files/storage.service.js';
import { findMyShop, requireActiveShop } from '../shops/shop-access.js';

const include = {
	category: { select: { path: true, nameEn: true, nameUr: true } },
	images: { orderBy: { sortOrder: 'asc' }, include: { file: true } },
} satisfies Prisma.ProductInclude;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof include }>;

@Injectable()
export class ProductsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly suggester: SuggestService,
		private readonly storage: StorageService,
	) {}

	// ───────────────────────────── shop side ─────────────────────────────

	async list(
		user: AuthUser,
		query: { status?: ProductView['status']; q?: string; limit: number; cursor?: string },
	): Promise<{ items: ProductView[]; nextCursor: string | null }> {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		const rows = await this.prisma.product.findMany({
			where: {
				shopId: shop.id,
				deletedAt: null,
				status: query.status ?? { not: 'ARCHIVED' },
				...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
				...(query.cursor ? { id: { lt: query.cursor } } : {}),
			},
			include,
			orderBy: { id: 'desc' },
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		return {
			items: page.map((r) => this.view(r)),
			nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async get(user: AuthUser, id: string): Promise<ProductView> {
		const shop = await findMyShop(this.prisma, user);
		return this.view(await this.mine(this.prisma, shop?.id, id));
	}

	async create(user: AuthUser, body: z.output<typeof createProductBody>): Promise<ProductView> {
		const shop = await requireActiveShop(this.prisma, user);
		this.assertAllowed(body.name, body.nameUr, body.description);
		const category = await this.suggester.requireLeaf(body.categoryId);
		const master = body.masterProductId
			? await this.prisma.masterProduct.findFirst({
					where: { id: body.masterProductId, isActive: true },
				})
			: null;
		if (body.masterProductId && !master) throw AppError.notFound('MASTER_PRODUCT_NOT_FOUND');
		await this.checkImages(user, body.imageFileIds ?? []);

		// The catalog module owns the suggestion log; ask it what was suggested (02 §2 boundaries).
		const suggested = body.suggestionId
			? await this.suggester.suggestedIdsFor(shop.id, body.suggestionId)
			: null;
		const categorySource = master
			? 'MASTER'
			: suggested?.includes(category.id)
				? 'SUGGESTED'
				: 'SHOPKEEPER';
		const stockMode = body.stockMode ?? 'TOGGLE';
		const flag = master ? await this.priceFlag(master.id, body.pricePaisa) : null;

		const product = await this.prisma.$transaction(async (tx) => {
			const row = await tx.product.create({
				data: {
					shopId: shop.id,
					districtId: shop.districtId,
					categoryId: category.id,
					masterProductId: master?.id ?? null,
					name: body.name,
					nameUr: body.nameUr ?? master?.nameUr ?? null,
					description: body.description ?? null,
					unitLabel: body.unitLabel ?? master?.unitLabel ?? null,
					pricePaisa: BigInt(body.pricePaisa),
					compareAtPaisa: body.compareAtPaisa ? BigInt(body.compareAtPaisa) : null,
					stockMode,
					stockQty: stockMode === 'TRACKED' ? (body.stockQty ?? 0) : null,
					inStock: stockMode === 'TRACKED' ? (body.stockQty ?? 0) > 0 : (body.inStock ?? true),
					sizeClass: body.sizeClass ?? master?.sizeClass ?? category.sizeClass,
					weightGrams: body.weightGrams ?? master?.weightGrams ?? null,
					status: category.isRestricted ? 'PENDING_REVIEW' : 'ACTIVE',
					categorySource,
					flagReason: flag,
					flaggedAt: flag ? new Date() : null,
				},
			});
			await this.setImages(
				tx,
				row.id,
				body.imageFileIds ?? (master?.defaultImageFileId ? [master.defaultImageFileId] : []),
			);
			return row;
		});
		if (body.suggestionId)
			await this.suggester.recordChoice(shop.id, body.suggestionId, category.id, product.id);
		return this.get(user, product.id);
	}

	async update(
		user: AuthUser,
		id: string,
		body: z.output<typeof updateProductBody>,
	): Promise<ProductView> {
		const shop = await requireActiveShop(this.prisma, user);
		const current = await this.mine(this.prisma, shop.id, id);
		if (current.status === 'ARCHIVED') throw AppError.notFound('PRODUCT_NOT_FOUND');
		const name = body.name ?? current.name;
		const nameUr = body.nameUr === undefined ? current.nameUr : body.nameUr;
		const description = body.description === undefined ? current.description : body.description;
		if (body.name !== undefined || body.nameUr !== undefined || body.description !== undefined)
			this.assertAllowed(name, nameUr, description);
		const category = body.categoryId ? await this.suggester.requireLeaf(body.categoryId) : null;
		if (body.imageFileIds) await this.checkImages(user, body.imageFileIds);

		const stockMode = body.stockMode ?? current.stockMode;
		const stockQty = stockMode === 'TRACKED' ? (body.stockQty ?? current.stockQty ?? 0) : null;
		const pricePaisa = body.pricePaisa ?? Number(current.pricePaisa);
		const compareAt =
			body.compareAtPaisa === undefined
				? current.compareAtPaisa
				: body.compareAtPaisa === null
					? null
					: BigInt(body.compareAtPaisa);
		if (compareAt !== null && compareAt <= BigInt(pricePaisa))
			throw AppError.badRequest(
				'VALIDATION_FAILED',
				'The "was" price must be higher than the price',
			);

		// What staff must look at again: content changed on a restricted or rejected item.
		const contentChanged =
			body.name !== undefined || body.description !== undefined || body.categoryId !== undefined;
		const restricted = category
			? category.isRestricted
			: ((await this.suggester.requireLeafOrNull(current.categoryId))?.isRestricted ?? false);
		let status = current.status;
		if (
			(current.status === 'REJECTED' && (contentChanged || body.imageFileIds)) ||
			(contentChanged && restricted && current.status !== 'PENDING_REVIEW')
		) {
			status = 'PENDING_REVIEW';
		}
		if (body.hidden === true && status === 'ACTIVE') status = 'HIDDEN';
		if (body.hidden === false && status === 'HIDDEN')
			status = restricted && contentChanged ? 'PENDING_REVIEW' : 'ACTIVE';

		const flag =
			body.pricePaisa !== undefined && current.masterProductId
				? await this.priceFlag(current.masterProductId, pricePaisa, current.id)
				: undefined;

		await this.prisma.$transaction(async (tx) => {
			await tx.product.update({
				where: { id: current.id },
				data: {
					name: body.name,
					nameUr: body.nameUr,
					description: body.description,
					unitLabel: body.unitLabel,
					categoryId: category?.id,
					categorySource: category ? 'SHOPKEEPER' : undefined,
					pricePaisa: body.pricePaisa !== undefined ? BigInt(body.pricePaisa) : undefined,
					compareAtPaisa: compareAt,
					stockMode,
					stockQty,
					inStock: stockMode === 'TRACKED' ? (stockQty ?? 0) > 0 : body.inStock,
					sizeClass: body.sizeClass,
					weightGrams: body.weightGrams,
					status,
					moderationNote: status === 'PENDING_REVIEW' ? null : undefined,
					...(flag !== undefined ? { flagReason: flag, flaggedAt: flag ? new Date() : null } : {}),
				},
			});
			if (body.imageFileIds) await this.setImages(tx, current.id, body.imageFileIds);
		});
		return this.get(user, current.id);
	}

	async bulkStock(
		user: AuthUser,
		items: { id: string; inStock: boolean }[],
	): Promise<{ updated: number }> {
		const shop = await requireActiveShop(this.prisma, user);
		let updated = 0;
		await this.prisma.$transaction(async (tx) => {
			for (const item of items) {
				// TRACKED products follow their quantity; only TOGGLE ones are switched here.
				const r = await tx.product.updateMany({
					where: { id: item.id, shopId: shop.id, deletedAt: null, stockMode: 'TOGGLE' },
					data: { inStock: item.inStock },
				});
				updated += r.count;
			}
		});
		return { updated };
	}

	/** "Delete" = archive: order history keeps pointing at it. */
	async archive(user: AuthUser, id: string): Promise<void> {
		const shop = await findMyShop(this.prisma, user);
		const product = await this.mine(this.prisma, shop?.id, id);
		await this.prisma.product.update({
			where: { id: product.id },
			data: { status: 'ARCHIVED', deletedAt: new Date(), inStock: false },
		});
	}

	// ───────────────────────────── staff moderation ─────────────────────────────

	async reviewQueue(
		districtIds: string[],
		query: { kind: 'pending' | 'flagged'; limit: number; cursor?: string },
	): Promise<{ items: ReviewQueueItem[]; nextCursor: string | null }> {
		const rows = await this.prisma.product.findMany({
			where: {
				deletedAt: null,
				...(districtIds.length ? { districtId: { in: districtIds } } : {}),
				...(query.kind === 'pending'
					? { status: 'PENDING_REVIEW' }
					: { flaggedAt: { not: null }, status: { in: ['ACTIVE', 'HIDDEN'] } }),
				...(query.cursor ? { id: { gt: query.cursor } } : {}),
			},
			include: { ...include, shop: { select: { name: true } } },
			orderBy: { id: 'asc' },
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		const items: ReviewQueueItem[] = [];
		for (const r of page) {
			items.push({
				...this.view(r),
				shopId: r.shopId,
				shopName: r.shop.name,
				flagReason: r.flagReason,
				medianPaisa: r.masterProductId ? await this.medianPrice(r.masterProductId, r.id) : null,
			});
		}
		return { items, nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null };
	}

	private async staffProduct(districtIds: string[], id: string) {
		const row = await this.prisma.product.findFirst({
			where: {
				id,
				deletedAt: null,
				...(districtIds.length ? { districtId: { in: districtIds } } : {}),
			},
		});
		if (!row) throw AppError.notFound('PRODUCT_NOT_FOUND');
		return row;
	}

	/** Pending → live, or a flagged item checked and fine. */
	async approve(districtIds: string[], id: string) {
		const row = await this.staffProduct(districtIds, id);
		if (row.status !== 'PENDING_REVIEW' && !row.flaggedAt)
			throw AppError.conflict('NOTHING_TO_REVIEW', 'This product is not waiting for review.');
		await this.prisma.product.update({
			where: { id },
			data: {
				status: row.status === 'PENDING_REVIEW' ? 'ACTIVE' : undefined,
				flagReason: null,
				flaggedAt: null,
				moderationNote: null,
			},
		});
		return this.adminView(id);
	}

	async reject(districtIds: string[], id: string, note: string) {
		await this.staffProduct(districtIds, id);
		await this.prisma.product.update({
			where: { id },
			data: { status: 'REJECTED', moderationNote: note, flagReason: null, flaggedAt: null },
		});
		return this.adminView(id);
	}

	async recategorise(districtIds: string[], id: string, categoryId: string) {
		const row = await this.staffProduct(districtIds, id);
		const category = await this.suggester.requireLeaf(categoryId);
		await this.prisma.product.update({
			where: { id },
			data: { categoryId: category.id, categorySource: 'ADMIN' },
		});
		// Learning loop: the product's name is a good search word for its real category.
		await this.suggester.addCandidate(category.id, row.name, 'RECATEGORISE');
		return this.adminView(id);
	}

	private async adminView(id: string): Promise<ProductView> {
		return this.view(await this.prisma.product.findUniqueOrThrow({ where: { id }, include }));
	}

	// ───────────────────────────── helpers ─────────────────────────────

	private async mine(db: Db, shopId: string | undefined, id: string): Promise<ProductRow> {
		const row = shopId
			? await db.product.findFirst({ where: { id, shopId, deletedAt: null }, include })
			: null;
		if (!row) throw AppError.notFound('PRODUCT_NOT_FOUND');
		return row;
	}

	private assertAllowed(...texts: (string | null | undefined)[]) {
		const hit = findProhibited(texts.filter(Boolean).join(' '));
		if (hit)
			throw AppError.unprocessable('PROHIBITED_ITEM', 'This item cannot be sold on QareebGo.', {
				group: hit.group,
			});
	}

	/** Only my own product photos that were not rejected. */
	private async checkImages(user: AuthUser, fileIds: string[]) {
		if (!fileIds.length) return;
		if (new Set(fileIds).size !== fileIds.length)
			throw AppError.badRequest('VALIDATION_FAILED', 'The same photo was added twice.');
		const files = await this.prisma.file.findMany({
			where: {
				id: { in: fileIds },
				ownerUserId: user.id,
				purpose: 'PRODUCT_IMAGE',
				status: { not: 'REJECTED' },
			},
			select: { id: true },
		});
		if (files.length !== fileIds.length)
			throw AppError.notFound('FILE_NOT_FOUND', 'One of the photos was not found.');
	}

	private async setImages(db: Db, productId: string, fileIds: string[]) {
		await db.productImage.deleteMany({ where: { productId } });
		if (fileIds.length)
			await db.productImage.createMany({
				data: fileIds.map((fileId, sortOrder) => ({ productId, fileId, sortOrder })),
			});
	}

	private async medianPrice(masterProductId: string, excludeId?: string): Promise<number | null> {
		const rows = await this.prisma.product.findMany({
			where: {
				masterProductId,
				status: 'ACTIVE',
				deletedAt: null,
				...(excludeId ? { id: { not: excludeId } } : {}),
			},
			select: { pricePaisa: true },
			take: 500,
		});
		if (rows.length < PRICE_OUTLIER_MIN_SAMPLES) return null;
		const m = median(rows.map((r) => Number(r.pricePaisa)));
		return m === null ? null : Math.round(m);
	}

	/** 'PRICE_OUTLIER' when far from the usual price of the same item, else null. */
	private async priceFlag(
		masterProductId: string,
		pricePaisa: number,
		excludeId?: string,
	): Promise<string | null> {
		return isPriceOutlier(pricePaisa, await this.medianPrice(masterProductId, excludeId))
			? 'PRICE_OUTLIER'
			: null;
	}

	view(r: ProductRow): ProductView {
		const image = (file: ProductRow['images'][number]['file']) => {
			const variants = (file.variants as Record<string, string> | null) ?? {};
			const ready = file.status === 'READY' && file.bucket === 'public';
			return {
				fileId: file.id,
				status: file.status,
				url: ready ? this.storage.publicUrl(variants.large ?? file.key) : null,
				thumbUrl: ready ? this.storage.publicUrl(variants.thumb ?? file.key) : null,
			};
		};
		return {
			id: r.id,
			name: r.name,
			nameUr: r.nameUr,
			description: r.description,
			unitLabel: r.unitLabel,
			pricePaisa: Number(r.pricePaisa),
			compareAtPaisa: r.compareAtPaisa === null ? null : Number(r.compareAtPaisa),
			stockMode: r.stockMode,
			inStock: r.inStock,
			stockQty: r.stockQty,
			sizeClass: r.sizeClass,
			weightGrams: r.weightGrams,
			status: r.status,
			moderationNote: r.moderationNote,
			flagged: r.flaggedAt !== null,
			categoryId: r.categoryId,
			categoryPath: r.category.path,
			categoryNameEn: r.category.nameEn,
			categoryNameUr: r.category.nameUr,
			masterProductId: r.masterProductId,
			images: r.images.map((i) => image(i.file)),
			createdAt: r.createdAt.toISOString(),
			updatedAt: r.updatedAt.toISOString(),
		};
	}
}
