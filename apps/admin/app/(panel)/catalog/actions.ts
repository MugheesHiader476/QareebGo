'use server';
/**
 * Catalog staff actions (task 2.9). Each one calls the API (which checks `catalog.manage` and
 * writes the audit log), then returns to the page with a short notice in the URL.
 */
import { csvToRecords, MASTER_IMPORT_BATCH } from '@qareebgo/shared';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffWrite } from '@/lib/auth';

const str = (form: FormData, key: string) => {
	const v = form.get(key);
	return typeof v === 'string' ? v.trim() : '';
};
const opt = (form: FormData, key: string) => str(form, key) || undefined;
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

/** Back to `path` with ?notice= or ?error= (pages show it). */
function back(path: string, result: { error?: string }, success: string): never {
	revalidatePath(path.split('?')[0] as string);
	const url = new URL(path, 'http://x');
	url.searchParams.set(result.error ? 'error' : 'notice', result.error ?? success);
	redirect(`${url.pathname}${url.search}`);
}

// ───────────────────────────── categories ─────────────────────────────

export async function createCategoryAction(form: FormData) {
	const parentId = opt(form, 'parentId');
	const result = await staffWrite('/admin/categories', 'POST', {
		parentId: parentId && isId(parentId) ? parentId : null,
		slug: str(form, 'slug'),
		nameEn: str(form, 'nameEn'),
		nameUr: str(form, 'nameUr'),
		nameRoman: str(form, 'nameRoman'),
		defaultSizeClass: str(form, 'defaultSizeClass') || 'M',
		isRestricted: form.get('isRestricted') === 'on',
	});
	back('/catalog', result, 'Category added.');
}

export async function updateCategoryAction(form: FormData) {
	const id = str(form, 'id');
	if (!isId(id)) back('/catalog', { error: 'Unknown category.' }, '');
	const vehicle = str(form, 'requiresVehicle');
	const commission = str(form, 'commissionPercent');
	const result = await staffWrite(`/admin/categories/${id}`, 'PATCH', {
		nameEn: str(form, 'nameEn'),
		nameUr: str(form, 'nameUr'),
		nameRoman: str(form, 'nameRoman'),
		iconKey: opt(form, 'iconKey') ?? null,
		defaultSizeClass: str(form, 'defaultSizeClass'),
		requiresVehicle: vehicle || null,
		commissionBps: commission === '' ? null : Math.round(Number(commission) * 100),
		isRestricted: form.get('isRestricted') === 'on',
		isActive: form.get('isActive') === 'on',
		sortOrder: Number(str(form, 'sortOrder') || 0),
	});
	back(`/catalog/categories/${id}`, result, 'Saved.');
}

export async function toggleCategoryAction(form: FormData) {
	const id = str(form, 'id');
	const result = await staffWrite(`/admin/categories/${id}`, 'PATCH', {
		isActive: form.get('isActive') === 'true',
	});
	back('/catalog', result, form.get('isActive') === 'true' ? 'Switched on.' : 'Switched off.');
}

export async function addKeywordAction(form: FormData) {
	const categoryId = str(form, 'categoryId');
	const result = await staffWrite('/admin/category-keywords', 'POST', {
		categoryId,
		term: str(form, 'term'),
		lang: str(form, 'lang'),
	});
	back(`/catalog/categories/${categoryId}`, result, 'Search word added.');
}

export async function removeKeywordAction(form: FormData) {
	const categoryId = str(form, 'categoryId');
	const result = await staffWrite(`/admin/category-keywords/${str(form, 'id')}`, 'DELETE');
	back(`/catalog/categories/${categoryId}`, result, 'Search word removed.');
}

// ───────────────────────────── learning loop ─────────────────────────────

export async function approveCandidateAction(form: FormData) {
	const term = opt(form, 'term');
	const result = await staffWrite(`/admin/keyword-candidates/${str(form, 'id')}/approve`, 'POST', {
		lang: str(form, 'lang'),
		...(term ? { term } : {}),
	});
	back('/catalog/suggestions', result, 'Added as a search word.');
}

export async function rejectCandidateAction(form: FormData) {
	const result = await staffWrite(`/admin/keyword-candidates/${str(form, 'id')}/reject`, 'POST');
	back('/catalog/suggestions', result, 'Dismissed.');
}

// ───────────────────────────── master products ─────────────────────────────

export async function createMasterAction(form: FormData) {
	const weight = str(form, 'weightGrams');
	const result = await staffWrite('/admin/master-products', 'POST', {
		categoryId: str(form, 'categoryId'),
		nameEn: str(form, 'nameEn'),
		nameUr: opt(form, 'nameUr') ?? null,
		nameRoman: opt(form, 'nameRoman') ?? null,
		brand: opt(form, 'brand') ?? null,
		unitLabel: opt(form, 'unitLabel') ?? null,
		barcode: opt(form, 'barcode') ?? null,
		...(opt(form, 'sizeClass') ? { sizeClass: str(form, 'sizeClass') } : {}),
		weightGrams: weight ? Number(weight) : null,
	});
	back('/catalog/master', result, 'Master product added.');
}

export async function toggleMasterAction(form: FormData) {
	const result = await staffWrite(`/admin/master-products/${str(form, 'id')}`, 'PATCH', {
		isActive: form.get('isActive') === 'true',
	});
	back('/catalog/master', result, 'Updated.');
}

/** CSV file → records → batches of 200 → summary. Row numbers match the spreadsheet. */
export async function importMasterAction(form: FormData) {
	const file = form.get('csv');
	if (!(file instanceof File) || file.size === 0)
		back('/catalog/master', { error: 'Choose a CSV file.' }, '');
	if (file.size > 900 * 1024)
		back(
			'/catalog/master',
			{ error: 'The file is larger than 900 KB. Split it into smaller files.' },
			'',
		);
	const records = csvToRecords(await file.text());
	if (!records.length)
		back('/catalog/master', { error: 'The file has no rows under the header.' }, '');
	let created = 0;
	let updated = 0;
	const errors: string[] = [];
	for (let start = 0; start < records.length; start += MASTER_IMPORT_BATCH) {
		const rows = records.slice(start, start + MASTER_IMPORT_BATCH);
		const result = await staffWrite<{
			created: number;
			updated: number;
			errors: { row: number; message: string }[];
		}>(`/admin/master-products/import?firstRow=${start + 2}`, 'POST', { rows });
		if (result.error)
			back('/catalog/master', { error: `Stopped at row ${start + 2}: ${result.error}` }, '');
		created += result.data?.created ?? 0;
		updated += result.data?.updated ?? 0;
		errors.push(...(result.data?.errors ?? []).map((e) => `row ${e.row}: ${e.message}`));
	}
	const summary = `Imported: ${created} new, ${updated} updated${errors.length ? `, ${errors.length} skipped (${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '; …' : ''})` : ''}.`;
	back('/catalog/master', errors.length && !created && !updated ? { error: summary } : {}, summary);
}

// ───────────────────────────── product moderation ─────────────────────────────

export async function approveProductAction(form: FormData) {
	const result = await staffWrite(`/admin/products/${str(form, 'id')}/approve`, 'POST');
	back(`/catalog/moderation?kind=${str(form, 'kind')}`, result, 'Approved.');
}

export async function rejectProductAction(form: FormData) {
	const result = await staffWrite(`/admin/products/${str(form, 'id')}/reject`, 'POST', {
		note: str(form, 'note'),
	});
	back(
		`/catalog/moderation?kind=${str(form, 'kind')}`,
		result,
		'Rejected; the shop sees your note.',
	);
}

export async function recategoriseProductAction(form: FormData) {
	const result = await staffWrite(`/admin/products/${str(form, 'id')}/recategorise`, 'POST', {
		categoryId: str(form, 'categoryId'),
	});
	back(`/catalog/moderation?kind=${str(form, 'kind')}`, result, 'Moved to the new category.');
}
