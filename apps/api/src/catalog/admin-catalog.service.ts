/**
 * Staff catalog tools (docs/plan/11 Catalog, 07): category editor, keywords, the learning-loop
 * queue and the master catalog with CSV import. Every write here is audit-logged by the
 * AuditInterceptor; changes reach the suggester through CategoryIndexService.invalidate().
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminCategoryView,
	type AdminMasterProductView,
	type ApproveCandidateBody,
	type createCategoryBody,
	type createKeywordBody,
	type createMasterProductBody,
	type KeywordCandidateView,
	type KeywordView,
	type MasterProductImportResult,
	masterProductImportRow,
	type UpdateCategoryBody,
	type updateMasterProductBody,
} from '@qareebgo/shared';
import type { z } from 'zod';
import { foundOr404 } from '../auth/ownership.js';
import { AppError } from '../common/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CategoryIndexService, sortTree } from './category-index.service.js';
import { CatalogService } from './catalog.service.js';

type Page<T> = { items: T[]; nextCursor: string | null };

@Injectable()
export class AdminCatalogService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly index: CategoryIndexService,
		private readonly catalog: CatalogService,
	) {}

	// ───────────────────────────── categories ─────────────────────────────

	async listCategories(): Promise<AdminCategoryView[]> {
		const rows = await this.prisma.category.findMany({
			include: { _count: { select: { keywords: true, products: { where: { deletedAt: null } } } } },
		});
		const views = rows.map((r) => ({
			id: r.id,
			parentId: r.parentId,
			slug: r.slug,
			path: r.path,
			level: r.level,
			nameEn: r.nameEn,
			nameUr: r.nameUr,
			nameRoman: r.nameRoman,
			iconKey: r.iconKey,
			sizeClass: r.defaultSizeClass,
			requiresVehicle: r.requiresVehicle,
			isRestricted: r.isRestricted,
			sortOrder: r.sortOrder,
			productCount: r._count.products,
			isActive: r.isActive,
			commissionBps: r.commissionBps,
			keywordCount: r._count.keywords,
		}));
		return sortTree(views);
	}

	async createCategory(body: z.output<typeof createCategoryBody>): Promise<AdminCategoryView> {
		const parent = body.parentId
			? foundOr404(
					await this.prisma.category.findUnique({ where: { id: body.parentId } }),
					'CATEGORY_NOT_FOUND',
				)
			: null;
		if (parent && parent.level >= 3)
			throw AppError.unprocessable('CATEGORY_TOO_DEEP', 'Categories have at most 3 levels.');
		const parentHasProducts = parent
			? await this.prisma.product.count({ where: { categoryId: parent.id, deletedAt: null } })
			: 0;
		if (parentHasProducts)
			throw AppError.unprocessable(
				'CATEGORY_HAS_PRODUCTS',
				'This category has products, so it cannot get sub-categories. Move the products first.',
			);
		const sortOrder =
			body.sortOrder ?? (await this.prisma.category.count({ where: { parentId: body.parentId } }));
		try {
			const row = await this.prisma.category.create({
				data: {
					parentId: body.parentId,
					slug: body.slug,
					path: parent ? `${parent.path}.${body.slug}` : body.slug,
					level: parent ? parent.level + 1 : 1,
					nameEn: body.nameEn,
					nameUr: body.nameUr,
					nameRoman: body.nameRoman,
					iconKey: body.iconKey ?? null,
					defaultSizeClass: body.defaultSizeClass,
					requiresVehicle: body.requiresVehicle ?? null,
					commissionBps: body.commissionBps ?? null,
					isRestricted: body.isRestricted,
					sortOrder,
				},
			});
			this.index.invalidate();
			return this.categoryView(row.id);
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict('CATEGORY_SLUG_TAKEN', 'Another category already uses this slug.');
			throw error;
		}
	}

	async updateCategory(id: string, body: UpdateCategoryBody): Promise<AdminCategoryView> {
		foundOr404(await this.prisma.category.findUnique({ where: { id } }), 'CATEGORY_NOT_FOUND');
		await this.prisma.category.update({
			where: { id },
			data: {
				nameEn: body.nameEn,
				nameUr: body.nameUr,
				nameRoman: body.nameRoman,
				iconKey: body.iconKey,
				defaultSizeClass: body.defaultSizeClass,
				requiresVehicle: body.requiresVehicle,
				commissionBps: body.commissionBps,
				isRestricted: body.isRestricted,
				isActive: body.isActive,
				sortOrder: body.sortOrder,
			},
		});
		this.index.invalidate();
		return this.categoryView(id);
	}

	private async categoryView(id: string): Promise<AdminCategoryView> {
		const all = await this.listCategories();
		return foundOr404(
			all.find((c) => c.id === id),
			'CATEGORY_NOT_FOUND',
		);
	}

	// ───────────────────────────── keywords ─────────────────────────────

	async listKeywords(categoryId: string): Promise<KeywordView[]> {
		foundOr404(
			await this.prisma.category.findUnique({ where: { id: categoryId } }),
			'CATEGORY_NOT_FOUND',
		);
		const rows = await this.prisma.categoryKeyword.findMany({
			where: { categoryId },
			orderBy: [{ lang: 'asc' }, { term: 'asc' }],
		});
		return rows.map((r) => ({
			id: r.id,
			categoryId: r.categoryId,
			term: r.term,
			lang: r.lang,
			weight: r.weight,
		}));
	}

	async addKeyword(body: z.output<typeof createKeywordBody>): Promise<KeywordView> {
		const category = foundOr404(
			await this.prisma.category.findUnique({ where: { id: body.categoryId } }),
			'CATEGORY_NOT_FOUND',
		);
		if (category.level !== 3)
			throw AppError.unprocessable(
				'KEYWORD_LEAF_ONLY',
				'Search words belong to the last level of categories.',
			);
		const term = body.term.toLowerCase();
		try {
			const row = await this.prisma.categoryKeyword.create({
				data: { categoryId: body.categoryId, term, lang: body.lang, weight: body.weight },
			});
			this.index.invalidate();
			return {
				id: row.id,
				categoryId: row.categoryId,
				term: row.term,
				lang: row.lang,
				weight: row.weight,
			};
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict('KEYWORD_EXISTS', 'This category already has this search word.');
			throw error;
		}
	}

	async removeKeyword(id: string): Promise<void> {
		foundOr404(
			await this.prisma.categoryKeyword.findUnique({ where: { id } }),
			'KEYWORD_NOT_FOUND',
		);
		await this.prisma.categoryKeyword.delete({ where: { id } });
		this.index.invalidate();
	}

	// ───────────────────────────── learning loop queue ─────────────────────────────

	async listCandidates(query: {
		status: 'PENDING' | 'APPROVED' | 'REJECTED';
		limit: number;
		cursor?: string;
	}): Promise<Page<KeywordCandidateView>> {
		const rows = await this.prisma.keywordCandidate.findMany({
			where: { status: query.status, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
			include: { category: { select: { nameEn: true, path: true } } },
			orderBy: [{ id: 'desc' }],
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		return {
			items: page
				.sort((a, b) => b.hits - a.hits)
				.map((r) => ({
					id: r.id,
					categoryId: r.categoryId,
					categoryNameEn: r.category.nameEn,
					categoryPath: r.category.path,
					term: r.term,
					source: r.source,
					hits: r.hits,
					status: r.status,
					createdAt: r.createdAt.toISOString(),
				})),
			nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async approveCandidate(
		id: string,
		adminId: string,
		body: ApproveCandidateBody,
	): Promise<KeywordView> {
		const candidate = foundOr404(
			await this.prisma.keywordCandidate.findFirst({ where: { id, status: 'PENDING' } }),
			'CANDIDATE_NOT_FOUND',
		);
		const keyword = await this.prisma.$transaction(async (tx) => {
			await tx.keywordCandidate.update({
				where: { id },
				data: { status: 'APPROVED', decidedBy: adminId, decidedAt: new Date() },
			});
			return tx.categoryKeyword.upsert({
				where: {
					categoryId_term: {
						categoryId: candidate.categoryId,
						term: (body.term ?? candidate.term).toLowerCase(),
					},
				},
				create: {
					categoryId: candidate.categoryId,
					term: (body.term ?? candidate.term).toLowerCase(),
					lang: body.lang,
					weight: 2,
				},
				update: {},
			});
		});
		this.index.invalidate();
		return {
			id: keyword.id,
			categoryId: keyword.categoryId,
			term: keyword.term,
			lang: keyword.lang,
			weight: keyword.weight,
		};
	}

	async rejectCandidate(id: string, adminId: string): Promise<void> {
		foundOr404(
			await this.prisma.keywordCandidate.findFirst({ where: { id, status: 'PENDING' } }),
			'CANDIDATE_NOT_FOUND',
		);
		await this.prisma.keywordCandidate.update({
			where: { id },
			data: { status: 'REJECTED', decidedBy: adminId, decidedAt: new Date() },
		});
	}

	// ───────────────────────────── master products ─────────────────────────────

	async listMasterProducts(query: {
		q?: string;
		categoryId?: string;
		limit: number;
		cursor?: string;
	}): Promise<Page<AdminMasterProductView>> {
		const rows = await this.prisma.masterProduct.findMany({
			where: {
				categoryId: query.categoryId,
				...(query.q
					? {
							OR: [
								{ nameEn: { contains: query.q, mode: 'insensitive' } },
								{ brand: { contains: query.q, mode: 'insensitive' } },
								{ barcode: query.q },
							],
						}
					: {}),
				...(query.cursor ? { id: { lt: query.cursor } } : {}),
			},
			include: { category: { select: { path: true } } },
			orderBy: { id: 'desc' },
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		const views = await this.catalog.toViews(page);
		return {
			items: page.map((r, i) => ({
				...(views[i] as AdminMasterProductView),
				isActive: r.isActive,
				categoryPath: r.category.path,
				imageFileId: r.defaultImageFileId,
			})),
			nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async createMasterProduct(body: z.output<typeof createMasterProductBody>) {
		await this.requireLeaf(body.categoryId);
		if (body.imageFileId) await this.requireProductImage(body.imageFileId);
		try {
			const row = await this.prisma.masterProduct.create({
				data: {
					categoryId: body.categoryId,
					nameEn: body.nameEn,
					nameUr: body.nameUr ?? null,
					nameRoman: body.nameRoman ?? null,
					brand: body.brand ?? null,
					unitLabel: body.unitLabel ?? null,
					barcode: body.barcode ?? null,
					sizeClass: body.sizeClass ?? (await this.defaultSize(body.categoryId)),
					weightGrams: body.weightGrams ?? null,
					defaultImageFileId: body.imageFileId ?? null,
				},
			});
			return this.masterView(row.id);
		} catch (error) {
			throw this.barcodeConflict(error);
		}
	}

	async updateMasterProduct(id: string, body: z.output<typeof updateMasterProductBody>) {
		foundOr404(
			await this.prisma.masterProduct.findUnique({ where: { id } }),
			'MASTER_PRODUCT_NOT_FOUND',
		);
		if (body.categoryId) await this.requireLeaf(body.categoryId);
		if (body.imageFileId) await this.requireProductImage(body.imageFileId);
		try {
			await this.prisma.masterProduct.update({
				where: { id },
				data: {
					categoryId: body.categoryId,
					nameEn: body.nameEn,
					nameUr: body.nameUr,
					nameRoman: body.nameRoman,
					brand: body.brand,
					unitLabel: body.unitLabel,
					barcode: body.barcode,
					sizeClass: body.sizeClass,
					weightGrams: body.weightGrams,
					defaultImageFileId: body.imageFileId,
					isActive: body.isActive,
				},
			});
		} catch (error) {
			throw this.barcodeConflict(error);
		}
		return this.masterView(id);
	}

	/** CSV rows (already split into records by the admin panel), max 200 per call. */
	async importMasterProducts(
		rows: Record<string, string>[],
		firstRowNumber = 2,
	): Promise<MasterProductImportResult> {
		const leaves = new Map(
			(
				await this.prisma.category.findMany({
					where: { level: 3 },
					select: { id: true, slug: true, defaultSizeClass: true },
				})
			).map((c) => [c.slug, c]),
		);
		const result: MasterProductImportResult = { created: 0, updated: 0, errors: [] };
		for (const [i, raw] of rows.entries()) {
			const rowNumber = firstRowNumber + i;
			const parsed = masterProductImportRow.safeParse(raw);
			if (!parsed.success) {
				const issue = parsed.error.issues[0];
				result.errors.push({
					row: rowNumber,
					message: `${issue?.path.join('.') || 'row'}: ${issue?.message}`,
				});
				continue;
			}
			const row = parsed.data;
			const category = leaves.get(row.categorySlug);
			if (!category) {
				result.errors.push({
					row: rowNumber,
					message: `categorySlug: unknown leaf "${row.categorySlug}"`,
				});
				continue;
			}
			const data = {
				categoryId: category.id,
				nameEn: row.nameEn,
				nameUr: row.nameUr ?? null,
				nameRoman: row.nameRoman ?? null,
				brand: row.brand ?? null,
				unitLabel: row.unitLabel ?? null,
				barcode: row.barcode ?? null,
				sizeClass: row.sizeClass ?? category.defaultSizeClass,
				weightGrams: row.weightGrams ?? null,
			};
			const existing = row.barcode
				? await this.prisma.masterProduct.findUnique({ where: { barcode: row.barcode } })
				: await this.prisma.masterProduct.findFirst({
						where: { categoryId: category.id, nameEn: { equals: row.nameEn, mode: 'insensitive' } },
					});
			if (existing) {
				await this.prisma.masterProduct.update({ where: { id: existing.id }, data });
				result.updated += 1;
			} else {
				await this.prisma.masterProduct.create({ data });
				result.created += 1;
			}
		}
		return result;
	}

	private async masterView(id: string): Promise<AdminMasterProductView> {
		const row = await this.prisma.masterProduct.findUniqueOrThrow({
			where: { id },
			include: { category: { select: { path: true } } },
		});
		const [view] = await this.catalog.toViews([row]);
		return {
			...(view as AdminMasterProductView),
			isActive: row.isActive,
			categoryPath: row.category.path,
			imageFileId: row.defaultImageFileId,
		};
	}

	private async requireLeaf(categoryId: string) {
		const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
		if (!category || category.level !== 3)
			throw AppError.unprocessable('CATEGORY_INVALID', 'Choose a category from the last level.');
		return category;
	}

	private async requireProductImage(fileId: string) {
		const file = await this.prisma.file.findFirst({
			where: { id: fileId, purpose: 'PRODUCT_IMAGE', status: 'READY' },
		});
		if (!file)
			throw AppError.unprocessable('IMAGE_INVALID', 'The photo is missing or not processed yet.');
	}

	private async defaultSize(categoryId: string) {
		return (await this.prisma.category.findUniqueOrThrow({ where: { id: categoryId } }))
			.defaultSizeClass;
	}

	private barcodeConflict(error: unknown) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
			return AppError.conflict('BARCODE_TAKEN', 'Another master product already has this barcode.');
		return error;
	}
}
