import type { AdminCategoryView, AdminMasterProductView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
	buttonClass,
	Card,
	inputClass,
	PageHeader,
	selectClass,
	StatusBadge,
} from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { createMasterAction, importMasterAction, toggleMasterAction } from '../actions';
import { CatalogTabs } from '../tabs';

export const metadata: Metadata = { title: 'Master products' };

const COLUMNS: [string, string][] = [
	['categorySlug', 'required — the leaf slug, e.g. cooking-oil (see the Categories tab)'],
	['nameEn', 'required — e.g. Dalda Cooking Oil 1L'],
	['nameUr', 'optional — Urdu name in Urdu script'],
	['nameRoman', 'optional'],
	['brand', 'optional'],
	['unitLabel', 'optional — e.g. 1 litre, 500 g, 12 pcs'],
	['barcode', 'optional — 8–14 digits; rows with a barcode update the item that has it'],
	['sizeClass', 'optional — S, M, L or XL (default: the category size)'],
	['weightGrams', 'optional — whole grams'],
];

export default async function MasterProductsPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string; cursor?: string; notice?: string; error?: string }>;
}) {
	const session = await requirePermission('catalog.manage');
	const params = await searchParams;
	const query = new URLSearchParams({ limit: '30' });
	if (params.q) query.set('q', params.q.slice(0, 80));
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const [page, categories] = await Promise.all([
		staffApi<{ items: AdminMasterProductView[]; nextCursor: string | null }>(
			session,
			`/admin/master-products?${query}`,
		),
		staffApi<{ items: AdminCategoryView[] }>(session, '/admin/categories'),
	]);
	const leaves = categories.items.filter((c) => c.level === 3 && c.isActive);
	const label = 'mb-1 block font-semibold text-ink-strong';

	return (
		<div className="space-y-6">
			<PageHeader
				title="Master products"
				intro="Common branded items with name, unit and category ready-made. A shopkeeper who picks one only sets the price and stock."
			/>
			<CatalogTabs active="master" notice={params.notice} error={params.error} />

			<div className="grid gap-6 xl:grid-cols-2">
				<Card title="Add one item">
					<form action={createMasterAction} className="grid gap-3 sm:grid-cols-2">
						<label className="text-sm sm:col-span-2">
							<span className={label}>Category</span>
							<select name="categoryId" required className={selectClass} defaultValue="">
								<option value="" disabled>
									Choose a category
								</option>
								{leaves.map((c) => (
									<option key={c.id} value={c.id}>
										{c.path.split('.').slice(0, 1)[0]} › {c.nameEn}
									</option>
								))}
							</select>
						</label>
						<input
							name="nameEn"
							required
							minLength={2}
							className={inputClass}
							placeholder="English name, e.g. Tapal Danedar 950g"
						/>
						<input name="nameUr" dir="rtl" className={inputClass} placeholder="اردو نام" />
						<input name="nameRoman" className={inputClass} placeholder="Roman Urdu name" />
						<input name="brand" className={inputClass} placeholder="Brand" />
						<input name="unitLabel" className={inputClass} placeholder="Unit, e.g. 950 g" />
						<input
							name="barcode"
							pattern="\d{8,14}"
							className={inputClass}
							placeholder="Barcode (digits)"
						/>
						<select name="sizeClass" className={selectClass} defaultValue="">
							<option value="">Size: category default</option>
							<option value="S">S</option>
							<option value="M">M</option>
							<option value="L">L</option>
							<option value="XL">XL</option>
						</select>
						<input
							name="weightGrams"
							type="number"
							min="1"
							className={inputClass}
							placeholder="Weight (grams)"
						/>
						<div className="sm:col-span-2">
							<button type="submit" className={buttonClass}>
								Add item
							</button>
						</div>
					</form>
				</Card>

				<Card title="Import a CSV file">
					<form action={importMasterAction} className="space-y-3">
						<input
							name="csv"
							type="file"
							accept=".csv,text/csv"
							required
							className="block text-sm"
						/>
						<button type="submit" className={buttonClass}>
							Import
						</button>
					</form>
					<p className="mt-4 text-sm text-ink-muted">
						First row = column names. Save from Excel as “CSV UTF-8” so Urdu stays readable. Rows
						with errors are skipped and listed. Columns:
					</p>
					<ul className="mt-2 space-y-1 text-sm">
						{COLUMNS.map(([name, help]) => (
							<li key={name}>
								<code className="rounded bg-surface-tint px-1 text-xs">{name}</code>{' '}
								<span className="text-ink-muted">{help}</span>
							</li>
						))}
					</ul>
				</Card>
			</div>

			<form className="flex gap-2" role="search">
				<input
					name="q"
					defaultValue={params.q}
					className={`${inputClass} max-w-sm`}
					placeholder="Search name, brand or barcode"
				/>
				<button type="submit" className={buttonClass}>
					Search
				</button>
			</form>

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								Item
							</th>
							<th scope="col" className="px-4 py-3">
								Category
							</th>
							<th scope="col" className="px-4 py-3">
								Unit
							</th>
							<th scope="col" className="px-4 py-3">
								Barcode
							</th>
							<th scope="col" className="px-4 py-3">
								Photo
							</th>
							<th scope="col" className="px-4 py-3">
								Status
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={6} className="px-4 py-10 text-center text-ink-muted">
									No master products yet. Import the starter CSV from packages/category-seed.
								</td>
							</tr>
						) : (
							page.items.map((m) => (
								<tr key={m.id}>
									<td className="px-4 py-2">
										<span className="font-semibold text-ink-strong">{m.nameEn}</span>
										{m.nameUr ? (
											<span className="block text-xs" dir="rtl">
												{m.nameUr}
											</span>
										) : null}
										{m.brand ? (
											<span className="block text-xs text-ink-muted">{m.brand}</span>
										) : null}
									</td>
									<td className="px-4 py-2">
										<code className="text-xs">{m.categoryPath}</code>
									</td>
									<td className="px-4 py-2">
										{m.unitLabel ?? '—'} · {m.sizeClass}
									</td>
									<td className="px-4 py-2 font-mono text-xs">{m.barcode ?? '—'}</td>
									<td className="px-4 py-2">{m.imageUrl ? 'yes' : '—'}</td>
									<td className="px-4 py-2">
										<form action={toggleMasterAction} className="flex items-center gap-2">
											<input type="hidden" name="id" value={m.id} />
											<input type="hidden" name="isActive" value={m.isActive ? 'false' : 'true'} />
											<StatusBadge
												status={m.isActive ? 'on' : 'off'}
												tone={m.isActive ? 'done' : 'neutral'}
											/>
											<button
												type="submit"
												className="text-xs font-semibold text-brand-600 hover:underline">
												{m.isActive ? 'Switch off' : 'Switch on'}
											</button>
										</form>
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>
			{page.nextCursor ? (
				<div className="text-right">
					<Link
						href={`/catalog/master?${new URLSearchParams({ ...(params.q ? { q: params.q } : {}), cursor: page.nextCursor })}`}
						className="font-semibold text-brand-600 hover:underline">
						More →
					</Link>
				</div>
			) : null}
		</div>
	);
}
