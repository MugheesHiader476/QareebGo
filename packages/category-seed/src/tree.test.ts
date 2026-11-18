import { searchKey } from '@qareebgo/shared';
import { describe, expect, it } from 'vitest';
import { buildTree, categoryTree, flattenTree, leafCategories } from './tree';

const rows = flattenTree(categoryTree);
const leaves = leafCategories();

describe('category tree (task 2.1)', () => {
	it('has about 150 leaves in 3 levels, and every slug and path is unique', () => {
		expect(leaves.length).toBeGreaterThanOrEqual(140);
		expect(leaves.length).toBeLessThanOrEqual(170);
		expect(new Set(rows.map((r) => r.slug)).size).toBe(rows.length);
		expect(new Set(rows.map((r) => r.path)).size).toBe(rows.length);
		for (const row of rows) {
			expect(row.path.split('.')).toHaveLength(row.level);
			if (row.parentSlug) expect(rows.some((r) => r.slug === row.parentSlug)).toBe(true);
		}
	});

	it('every leaf has at least 10 search words, with Urdu and Roman Urdu among them', () => {
		for (const leaf of leaves) {
			expect(leaf.keywords.length, leaf.slug).toBeGreaterThanOrEqual(10);
			expect(
				leaf.keywords.some((k) => k.lang === 'ur'),
				leaf.slug,
			).toBe(true);
			expect(
				leaf.keywords.some((k) => k.lang === 'roman'),
				leaf.slug,
			).toBe(true);
		}
	});

	it('a leaf does not repeat the same search word', () => {
		for (const leaf of leaves) {
			const keys = leaf.keywords.map((k) => searchKey(k.term));
			expect(new Set(keys).size, leaf.slug).toBe(keys.length);
		}
	});

	it('things QareebGo does not sell (D-045) have no category', () => {
		const banned =
			/\b(lpg|gas cylinder|cylinder|meat|mutton|beef|chicken meat|veterinary|vet medicine)\b/i;
		for (const row of rows) {
			expect(banned.test(`${row.nameEn} ${row.nameRoman}`), row.slug).toBe(false);
			for (const k of row.keywords)
				expect(banned.test(k.term), `${row.slug}: ${k.term}`).toBe(false);
		}
		expect(categoryTree.excluded).toEqual(['lpg-gas-cylinders', 'meat-poultry', 'veterinary']);
	});

	it('only medicines, first aid and pesticides are restricted', () => {
		expect(leaves.filter((l) => l.isRestricted).map((l) => l.slug)).toEqual([
			'otc-medicines',
			'first-aid',
			'pesticides',
		]);
	});

	it('very large items need a pickup', () => {
		for (const leaf of leaves.filter((l) => l.defaultSizeClass === 'XL')) {
			expect(leaf.requiresVehicle, leaf.slug).toBe('PICKUP');
		}
	});

	it('a database export rebuilds exactly the same tree', () => {
		const rebuilt = buildTree(rows, {
			version: categoryTree.version,
			excluded: categoryTree.excluded,
		});
		expect(rebuilt).toEqual(categoryTree);
	});
});
