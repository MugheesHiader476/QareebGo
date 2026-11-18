/**
 * The QareebGo category tree (docs/plan/07 §1): Department → Category → Leaf, max 3 levels.
 * Products attach to LEAVES only. `categories.json` is the reviewed source: it is seeded into the
 * database once, then edited by CATALOG admins, and re-exported from the database each release.
 */
import { SizeClass, VehicleClass } from '@qareebgo/shared';
import { z } from 'zod';
import data from '../categories.json';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase-with-dashes');
/** Urdu names must actually be written in Urdu (Arabic script), not Roman. */
const urdu = z.string().regex(/[\u0600-\u06FF]/, 'must be written in Urdu script');
const names = { slug, en: z.string().min(2), ur: urdu, roman: z.string().min(2) };

export const keywordSet = z
	.object({
		en: z.array(z.string().min(2)),
		ur: z.array(urdu),
		roman: z.array(z.string().min(2)),
	})
	.strict();

const leafNode = z
	.object({
		...names,
		size: SizeClass.schema,
		vehicle: VehicleClass.schema.optional(),
		restricted: z.literal(true).optional(),
		keywords: keywordSet,
	})
	.strict();

const categoryNode = z
	.object({ ...names, size: SizeClass.schema.optional(), children: z.array(leafNode).min(1) })
	.strict();

const departmentNode = z
	.object({
		...names,
		icon: z.string().min(1),
		size: SizeClass.schema,
		children: z.array(categoryNode).min(1),
	})
	.strict();

export const categoryTreeSchema = z
	.object({
		version: z.number().int().positive(),
		/** Things QareebGo never sells (owner decision D-045) — kept here so reviewers can see it. */
		excluded: z.array(z.string()),
		departments: z.array(departmentNode).min(1),
	})
	.strict();

export type CategoryTree = z.infer<typeof categoryTreeSchema>;
export type KeywordLang = 'en' | 'ur' | 'roman';

/** One row per node, ready to insert: parents always come before their children. */
export type FlatCategory = {
	slug: string;
	parentSlug: string | null;
	/** Dotted slug path from the root, e.g. "grocery.oil-ghee.cooking-oil". */
	path: string;
	level: 1 | 2 | 3;
	nameEn: string;
	nameUr: string;
	nameRoman: string;
	iconKey: string | null;
	defaultSizeClass: SizeClass;
	requiresVehicle: VehicleClass | null;
	isRestricted: boolean;
	sortOrder: number;
	keywords: { term: string; lang: KeywordLang }[];
};

export function flattenTree(tree: CategoryTree): FlatCategory[] {
	const rows: FlatCategory[] = [];
	tree.departments.forEach((dept, d) => {
		rows.push({
			slug: dept.slug,
			parentSlug: null,
			path: dept.slug,
			level: 1,
			nameEn: dept.en,
			nameUr: dept.ur,
			nameRoman: dept.roman,
			iconKey: dept.icon,
			defaultSizeClass: dept.size,
			requiresVehicle: null,
			isRestricted: false,
			sortOrder: d,
			keywords: [],
		});
		dept.children.forEach((cat, c) => {
			const catPath = `${dept.slug}.${cat.slug}`;
			rows.push({
				slug: cat.slug,
				parentSlug: dept.slug,
				path: catPath,
				level: 2,
				nameEn: cat.en,
				nameUr: cat.ur,
				nameRoman: cat.roman,
				iconKey: null,
				defaultSizeClass: cat.size ?? dept.size,
				requiresVehicle: null,
				isRestricted: cat.children.every((leaf) => leaf.restricted === true),
				sortOrder: c,
				keywords: [],
			});
			cat.children.forEach((leaf, l) => {
				rows.push({
					slug: leaf.slug,
					parentSlug: cat.slug,
					path: `${catPath}.${leaf.slug}`,
					level: 3,
					nameEn: leaf.en,
					nameUr: leaf.ur,
					nameRoman: leaf.roman,
					iconKey: null,
					defaultSizeClass: leaf.size,
					requiresVehicle: leaf.vehicle ?? null,
					isRestricted: leaf.restricted === true,
					sortOrder: l,
					keywords: (['en', 'ur', 'roman'] as const).flatMap((lang) =>
						leaf.keywords[lang].map((term) => ({ term, lang })),
					),
				});
			});
		});
	});
	return rows;
}

/** The reviewed tree shipped with this package (validated on first use). */
export const categoryTree: CategoryTree = categoryTreeSchema.parse(data);

/** Leaves only — the categories a product can be put in. */
export const leafCategories = (tree: CategoryTree = categoryTree) =>
	flattenTree(tree).filter((row) => row.level === 3);

/**
 * Rebuilds the JSON tree from database rows (the export script, run each release so git
 * matches what admins changed in the panel). Inverse of `flattenTree`.
 */
export function buildTree(
	rows: readonly FlatCategory[],
	meta: Pick<CategoryTree, 'version' | 'excluded'>,
): CategoryTree {
	const byOrder = (a: FlatCategory, b: FlatCategory) =>
		a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug);
	const childrenOf = (slug: string) => rows.filter((r) => r.parentSlug === slug).sort(byOrder);
	const keywordsOf = (row: FlatCategory) => ({
		en: row.keywords.filter((k) => k.lang === 'en').map((k) => k.term),
		ur: row.keywords.filter((k) => k.lang === 'ur').map((k) => k.term),
		roman: row.keywords.filter((k) => k.lang === 'roman').map((k) => k.term),
	});
	const departments = rows
		.filter((r) => r.level === 1)
		.sort(byOrder)
		.map((dept) => ({
			slug: dept.slug,
			en: dept.nameEn,
			ur: dept.nameUr,
			roman: dept.nameRoman,
			icon: dept.iconKey ?? 'dots-horizontal',
			size: dept.defaultSizeClass,
			children: childrenOf(dept.slug).map((cat) => ({
				slug: cat.slug,
				en: cat.nameEn,
				ur: cat.nameUr,
				roman: cat.nameRoman,
				...(cat.defaultSizeClass !== dept.defaultSizeClass ? { size: cat.defaultSizeClass } : {}),
				children: childrenOf(cat.slug).map((leaf) => ({
					slug: leaf.slug,
					en: leaf.nameEn,
					ur: leaf.nameUr,
					roman: leaf.nameRoman,
					size: leaf.defaultSizeClass,
					...(leaf.requiresVehicle ? { vehicle: leaf.requiresVehicle } : {}),
					...(leaf.isRestricted ? { restricted: true as const } : {}),
					keywords: keywordsOf(leaf),
				})),
			})),
		}));
	return categoryTreeSchema.parse({ ...meta, departments });
}
