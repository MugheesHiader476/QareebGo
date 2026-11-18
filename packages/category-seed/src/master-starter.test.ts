/**
 * Task 2.10: the master-catalog starter file must import cleanly with the same rules the admin
 * import uses (masterProductImportRow), point at real leaf categories, and contain nothing prohibited.
 */
import { csvToRecords, findProhibited, masterProductImportRow } from '@qareebgo/shared';
import { describe, expect, it } from 'vitest';
import starter from '../master-products.starter.csv?raw';
import { leafCategories } from './tree';

const rows = csvToRecords(starter);
const leaves = new Set(leafCategories().map((l) => l.slug));

describe('master catalog starter set (task 2.10)', () => {
	it('has 100+ items, each valid for the admin import', () => {
		expect(rows.length).toBeGreaterThanOrEqual(100);
		rows.forEach((row, i) => {
			const parsed = masterProductImportRow.safeParse(row);
			expect(parsed.success, `row ${i + 2}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
			expect(leaves.has(row.categorySlug ?? ''), `row ${i + 2}: ${row.categorySlug}`).toBe(true);
		});
	});

	it('no item is prohibited and names are unique', () => {
		for (const row of rows)
			expect(findProhibited(`${row.nameEn} ${row.nameRoman ?? ''}`), row.nameEn).toBeNull();
		const names = rows.map((r) => r.nameEn?.toLowerCase());
		expect(new Set(names).size).toBe(names.length);
	});

	it('no category search word is itself prohibited (the tree and the block list agree)', () => {
		for (const leaf of leafCategories()) {
			for (const k of leaf.keywords)
				expect(findProhibited(k.term), `${leaf.slug}: ${k.term}`).toBeNull();
		}
	});
});
