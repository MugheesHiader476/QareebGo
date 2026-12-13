/**
 * Shop products (docs/plan/06 §2 Shop management, 07 §3 moderation, 10 §3.3 Products / Add product)
 * and the staff moderation queue (11 Catalog). Prices are integer paisa set by the shopkeeper;
 * order totals are always computed on the server.
 */
import { z } from 'zod';
import { ProductStatus, SizeClass, StockMode } from '../enums';
import { paginatedSchema, paginationQuerySchema } from '../schemas/common';

export const MAX_PRODUCT_IMAGES = 5;
/** Rs 1 … Rs 10,00,000 per item. */
export const productPriceSchema = z.number().int().min(100).max(100_000_000);

export const productImageView = z.object({
	fileId: z.uuid(),
	status: z.enum(['PENDING_UPLOAD', 'READY', 'REJECTED']),
	url: z.url().nullable(),
	thumbUrl: z.url().nullable(),
});

/** Tracked stock at or below this many counts as "running low" (doc 18 §2.7, D-105). */
export const LOW_STOCK_AT = 3;

export const productView = z.object({
	id: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	description: z.string().nullable(),
	unitLabel: z.string().nullable(),
	pricePaisa: z.number().int(),
	compareAtPaisa: z.number().int().nullable(),
	stockMode: StockMode.schema,
	inStock: z.boolean(),
	stockQty: z.number().int().nullable(),
	sizeClass: SizeClass.schema,
	weightGrams: z.number().int().nullable(),
	status: ProductStatus.schema,
	/** Why staff rejected or hid it. */
	moderationNote: z.string().nullable(),
	/** Waiting for a staff check while still listed (e.g. unusual price). */
	flagged: z.boolean(),
	categoryId: z.uuid(),
	categoryPath: z.string(),
	categoryNameEn: z.string(),
	categoryNameUr: z.string(),
	masterProductId: z.uuid().nullable(),
	images: z.array(productImageView),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type ProductView = z.infer<typeof productView>;

export const shopProductQuery = paginationQuerySchema
	.extend({
		status: ProductStatus.schema.optional(),
		q: z.string().trim().min(1).max(80).optional(),
	})
	.strict();
export const shopProductPage = paginatedSchema(productView);

const productFields = {
	name: z.string().trim().min(2).max(120),
	nameUr: z.string().trim().max(120).nullable().optional(),
	description: z.string().trim().max(1000).nullable().optional(),
	unitLabel: z.string().trim().max(30).nullable().optional(),
	categoryId: z.uuid(),
	pricePaisa: productPriceSchema,
	compareAtPaisa: productPriceSchema.nullable().optional(),
	stockMode: StockMode.schema.optional(),
	inStock: z.boolean().optional(),
	stockQty: z.number().int().min(0).max(1_000_000).nullable().optional(),
	sizeClass: SizeClass.schema.optional(),
	weightGrams: z.number().int().min(1).max(2_000_000).nullable().optional(),
	imageFileIds: z.array(z.uuid()).max(MAX_PRODUCT_IMAGES).optional(),
};

const stockRule = (v: { stockMode?: string; stockQty?: number | null }) =>
	v.stockMode !== 'TRACKED' || (v.stockQty !== undefined && v.stockQty !== null);
const compareRule = (v: { pricePaisa?: number; compareAtPaisa?: number | null }) =>
	!v.compareAtPaisa || v.pricePaisa === undefined || v.compareAtPaisa > v.pricePaisa;

export const createProductBody = z
	.object({
		...productFields,
		/** Started from a master catalog item. */
		masterProductId: z.uuid().optional(),
		/** From POST /catalog/suggest-category — lets the learning loop see the final choice. */
		suggestionId: z.uuid().optional(),
	})
	.strict()
	.refine(stockRule, { message: 'Enter how many you have in stock', path: ['stockQty'] })
	.refine(compareRule, {
		message: 'The "was" price must be higher than the price',
		path: ['compareAtPaisa'],
	});
export type CreateProductBody = z.input<typeof createProductBody>;

export const updateProductBody = z
	.object(productFields)
	.partial()
	.extend({
		/** Hide from buyers (true) or show again (false). */
		hidden: z.boolean().optional(),
	})
	.strict()
	.refine(stockRule, { message: 'Enter how many you have in stock', path: ['stockQty'] })
	.refine(compareRule, {
		message: 'The "was" price must be higher than the price',
		path: ['compareAtPaisa'],
	})
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProductBody = z.input<typeof updateProductBody>;

export const bulkStockBody = z
	.object({
		items: z
			.array(z.object({ id: z.uuid(), inStock: z.boolean() }).strict())
			.min(1)
			.max(100),
	})
	.strict();
export type BulkStockBody = z.input<typeof bulkStockBody>;
export const bulkStockResponse = z.object({ updated: z.number().int() });

// ───────────────────────────── admin moderation ─────────────────────────────

export const reviewQueueQuery = paginationQuerySchema
	.extend({
		/** pending = restricted / re-submitted items waiting; flagged = listed but unusual (price). */
		kind: z.enum(['pending', 'flagged']).default('pending'),
	})
	.strict();

export const reviewQueueItem = productView.extend({
	shopId: z.uuid(),
	shopName: z.string(),
	flagReason: z.string().nullable(),
	/** Usual price of the same master item, when known. */
	medianPaisa: z.number().int().nullable(),
});
export type ReviewQueueItem = z.infer<typeof reviewQueueItem>;
export const reviewQueuePage = paginatedSchema(reviewQueueItem);

export const rejectProductBody = z.object({ note: z.string().trim().min(3).max(500) }).strict();
export const recategoriseProductBody = z.object({ categoryId: z.uuid() }).strict();
