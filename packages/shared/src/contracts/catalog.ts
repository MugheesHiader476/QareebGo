/**
 * Catalog contracts: category tree, master products, category suggestion and the admin catalog
 * tools (docs/plan/07, 06 §2 Catalog, 11 Catalog). Products of a shop are in ./products.ts.
 */
import { z } from 'zod';
import { SizeClass, VehicleClass } from '../enums';
import { bpsSchema, paginatedSchema, paginationQuerySchema } from '../schemas/common';

const slug = z
	.string()
	.trim()
	.min(2)
	.max(60)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes');
const urduName = z
	.string()
	.trim()
	.min(1)
	.max(80)
	.regex(/[\u0600-\u06FF]/, 'Write the Urdu name in Urdu script');
const name = z.string().trim().min(2).max(80);

// ───────────────────────────── category tree (public) ─────────────────────────────

export const categoryView = z.object({
	id: z.uuid(),
	parentId: z.uuid().nullable(),
	slug: z.string(),
	/** Dotted slug path from the root ("grocery.oil-ghee.cooking-oil"). */
	path: z.string(),
	level: z.number().int().min(1).max(3),
	nameEn: z.string(),
	nameUr: z.string(),
	nameRoman: z.string().nullable(),
	iconKey: z.string().nullable(),
	sizeClass: SizeClass.schema,
	requiresVehicle: VehicleClass.schema.nullable(),
	/** Products here wait for staff review before buyers see them. */
	isRestricted: z.boolean(),
	sortOrder: z.number().int(),
	/** Live products in this category (and below) in the requested district; 0 without one. */
	productCount: z.number().int().nonnegative(),
});
export type CategoryView = z.infer<typeof categoryView>;

export const categoryTreeQuery = z.object({ districtId: z.uuid().optional() }).strict();

/** Flat list, parents before children, ordered for display. Clients build the tree. */
export const categoryTreeResponse = z.object({
	version: z.string(),
	items: z.array(categoryView),
});
export type CategoryTreeResponse = z.infer<typeof categoryTreeResponse>;

// ───────────────────────────── master products ─────────────────────────────

export const masterProductView = z.object({
	id: z.uuid(),
	categoryId: z.uuid(),
	nameEn: z.string(),
	nameUr: z.string().nullable(),
	nameRoman: z.string().nullable(),
	brand: z.string().nullable(),
	unitLabel: z.string().nullable(),
	barcode: z.string().nullable(),
	sizeClass: SizeClass.schema,
	weightGrams: z.number().int().nullable(),
	imageUrl: z.url().nullable(),
});
export type MasterProductView = z.infer<typeof masterProductView>;

export const barcodeSchema = z
	.string()
	.trim()
	.regex(/^\d{8,14}$/, 'A barcode has 8 to 14 digits');

export const masterProductQuery = paginationQuerySchema
	.extend({
		q: z.string().trim().min(2).max(80).optional(),
		barcode: barcodeSchema.optional(),
		categoryId: z.uuid().optional(),
	})
	.strict();
export const masterProductPage = paginatedSchema(masterProductView);

// ───────────────────────────── category suggestion ─────────────────────────────

export const SUGGESTION_SOURCES = ['MASTER', 'KEYWORD', 'LLM', 'NONE'] as const;

export const suggestCategoryBody = z
	.object({
		/** What the shopkeeper typed (or voice-to-text): "Dalda 1kg", "چینی", "cheeni". */
		text: z.string().trim().min(2).max(120),
		description: z.string().trim().max(200).optional(),
		barcode: barcodeSchema.optional(),
	})
	.strict();
export type SuggestCategoryBody = z.input<typeof suggestCategoryBody>;

export const categorySuggestion = z.object({
	categoryId: z.uuid(),
	path: z.string(),
	nameEn: z.string(),
	nameUr: z.string(),
	isRestricted: z.boolean(),
	/** 0–1: how sure the suggester is. */
	confidence: z.number().min(0).max(1),
});
export type CategorySuggestion = z.infer<typeof categorySuggestion>;

export const suggestCategoryResponse = z.object({
	/** Send back as `suggestionId` when saving the product (learning loop). */
	suggestionId: z.uuid(),
	source: z.enum(SUGGESTION_SOURCES),
	/** A ready-made catalog item matched by barcode or name: offer it first. */
	masterProduct: masterProductView.nullable(),
	/** Up to 3, best first. Empty → show the category browser. */
	suggestions: z.array(categorySuggestion).max(3),
});
export type SuggestCategoryResponse = z.infer<typeof suggestCategoryResponse>;

// ───────────────────────────── admin: categories ─────────────────────────────

export const adminCategoryView = categoryView.extend({
	isActive: z.boolean(),
	commissionBps: z.number().int().nullable(),
	keywordCount: z.number().int().nonnegative(),
});
export type AdminCategoryView = z.infer<typeof adminCategoryView>;
export const adminCategoryList = z.object({ items: z.array(adminCategoryView) });

export const createCategoryBody = z
	.object({
		parentId: z.uuid().nullable().default(null),
		slug,
		nameEn: name,
		nameUr: urduName,
		nameRoman: name,
		iconKey: z.string().trim().max(60).nullable().optional(),
		defaultSizeClass: SizeClass.schema,
		requiresVehicle: VehicleClass.schema.nullable().optional(),
		commissionBps: bpsSchema.nullable().optional(),
		isRestricted: z.boolean().default(false),
		sortOrder: z.number().int().min(0).max(10_000).optional(),
	})
	.strict();
export type CreateCategoryBody = z.input<typeof createCategoryBody>;

export const updateCategoryBody = z
	.object({
		nameEn: name.optional(),
		nameUr: urduName.optional(),
		nameRoman: name.optional(),
		iconKey: z.string().trim().max(60).nullable().optional(),
		defaultSizeClass: SizeClass.schema.optional(),
		requiresVehicle: VehicleClass.schema.nullable().optional(),
		commissionBps: bpsSchema.nullable().optional(),
		isRestricted: z.boolean().optional(),
		isActive: z.boolean().optional(),
		sortOrder: z.number().int().min(0).max(10_000).optional(),
	})
	.strict()
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCategoryBody = z.input<typeof updateCategoryBody>;

// ───────────────────────────── admin: keywords & learning loop ─────────────────────────────

export const KeywordLang = z.enum(['en', 'ur', 'roman']);
export type KeywordLang = z.infer<typeof KeywordLang>;

export const keywordView = z.object({
	id: z.uuid(),
	categoryId: z.uuid(),
	term: z.string(),
	lang: KeywordLang,
	weight: z.number().int(),
});
export type KeywordView = z.infer<typeof keywordView>;
export const keywordList = z.object({ items: z.array(keywordView) });

export const createKeywordBody = z
	.object({
		categoryId: z.uuid(),
		term: z.string().trim().min(2).max(60),
		lang: KeywordLang,
		weight: z.number().int().min(1).max(5).default(2),
	})
	.strict();
export type CreateKeywordBody = z.input<typeof createKeywordBody>;

export const keywordCandidateView = z.object({
	id: z.uuid(),
	categoryId: z.uuid(),
	categoryNameEn: z.string(),
	categoryPath: z.string(),
	term: z.string(),
	/** OVERRIDE = shopkeepers picked this category for this text; RECATEGORISE = staff moved a product. */
	source: z.string(),
	hits: z.number().int(),
	status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
	createdAt: z.iso.datetime(),
});
export type KeywordCandidateView = z.infer<typeof keywordCandidateView>;

export const keywordCandidateQuery = paginationQuerySchema
	.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING') })
	.strict();
export const keywordCandidatePage = paginatedSchema(keywordCandidateView);

export const approveCandidateBody = z
	.object({ lang: KeywordLang, term: z.string().trim().min(2).max(60).optional() })
	.strict();
export type ApproveCandidateBody = z.input<typeof approveCandidateBody>;

// ───────────────────────────── admin: master products ─────────────────────────────

export const adminMasterProductView = masterProductView.extend({
	isActive: z.boolean(),
	categoryPath: z.string(),
	imageFileId: z.uuid().nullable(),
});
export type AdminMasterProductView = z.infer<typeof adminMasterProductView>;
export const adminMasterProductQuery = paginationQuerySchema
	.extend({
		q: z.string().trim().min(1).max(80).optional(),
		categoryId: z.uuid().optional(),
	})
	.strict();
export const adminMasterProductPage = paginatedSchema(adminMasterProductView);

const masterProductFields = {
	categoryId: z.uuid(),
	nameEn: name.max(120),
	nameUr: urduName.max(120).nullable().optional(),
	nameRoman: name.max(120).nullable().optional(),
	brand: z.string().trim().max(60).nullable().optional(),
	unitLabel: z.string().trim().max(30).nullable().optional(),
	barcode: barcodeSchema.nullable().optional(),
	sizeClass: SizeClass.schema.optional(),
	weightGrams: z.number().int().min(1).max(2_000_000).nullable().optional(),
	imageFileId: z.uuid().nullable().optional(),
};

export const createMasterProductBody = z.object(masterProductFields).strict();
export type CreateMasterProductBody = z.input<typeof createMasterProductBody>;

export const updateMasterProductBody = z
	.object(masterProductFields)
	.partial()
	.extend({ isActive: z.boolean().optional() })
	.strict()
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateMasterProductBody = z.input<typeof updateMasterProductBody>;

/** One CSV row of the master-catalog import (task 2.10 format — see docs/plan/07 §2.5). */
export const masterProductImportRow = z
	.object({
		categorySlug: slug,
		nameEn: name.max(120),
		nameUr: urduName.max(120).optional(),
		nameRoman: name.max(120).optional(),
		brand: z.string().trim().max(60).optional(),
		unitLabel: z.string().trim().max(30).optional(),
		barcode: barcodeSchema.optional(),
		sizeClass: SizeClass.schema.optional(),
		weightGrams: z.coerce.number().int().min(1).max(2_000_000).optional(),
	})
	.strict();
export type MasterProductImportRow = z.infer<typeof masterProductImportRow>;

/** Imports are sent in batches so each request stays small. */
export const MASTER_IMPORT_BATCH = 200;
export const masterProductImportBody = z
	.object({ rows: z.array(z.record(z.string(), z.string())).min(1).max(MASTER_IMPORT_BATCH) })
	.strict();
export const masterProductImportResult = z.object({
	created: z.number().int(),
	updated: z.number().int(),
	errors: z.array(z.object({ row: z.number().int(), message: z.string() })),
});
export type MasterProductImportResult = z.infer<typeof masterProductImportResult>;
