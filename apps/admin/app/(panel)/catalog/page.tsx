import type { AdminCategoryView } from '@qareebgo/shared';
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
import { createCategoryAction, toggleCategoryAction } from './actions';
import { CatalogTabs } from './tabs';

export const metadata: Metadata = { title: 'Catalog' };

export default async function CategoriesPage({
	searchParams,
}: {
	searchParams: Promise<{ notice?: string; error?: string; show?: string }>;
}) {
	const session = await requirePermission('catalog.manage');
	const params = await searchParams;
	const { items } = await staffApi<{ items: AdminCategoryView[] }>(session, '/admin/categories');
	const parents = items.filter((c) => c.level < 3);
	const shown = params.show === 'all' ? items : items.filter((c) => c.level < 3 || c.isActive);

	return (
		<div className="space-y-6">
			<PageHeader
				title="Catalog"
				intro="QareebGo's own category tree: Department → Category → Leaf. Products go in leaves. Categories are never deleted — switch them off instead."
			/>
			<CatalogTabs active="categories" notice={params.notice} error={params.error} />

			<Card title="Add a category">
				<form action={createCategoryAction} className="grid gap-3 md:grid-cols-3">
					<label className="text-sm">
						<span className="mb-1 block font-semibold text-ink-strong">Under</span>
						<select name="parentId" className={selectClass} defaultValue="">
							<option value="">— Top level (department) —</option>
							{parents.map((p) => (
								<option key={p.id} value={p.id}>
									{p.level === 2 ? '— ' : ''}
									{p.nameEn}
								</option>
							))}
						</select>
					</label>
					<label className="text-sm">
						<span className="mb-1 block font-semibold text-ink-strong">
							Slug (a-z, 0-9, dashes)
						</span>
						<input
							name="slug"
							required
							pattern="[a-z0-9]+(-[a-z0-9]+)*"
							className={inputClass}
							placeholder="kites"
						/>
					</label>
					<label className="text-sm">
						<span className="mb-1 block font-semibold text-ink-strong">Size</span>
						<select name="defaultSizeClass" className={selectClass} defaultValue="M">
							<option value="S">S — shopping bag (bike)</option>
							<option value="M">M — bike box (bike)</option>
							<option value="L">L — bulky (rickshaw)</option>
							<option value="XL">XL — very large (pickup)</option>
						</select>
					</label>
					<input name="nameEn" required className={inputClass} placeholder="English name" />
					<input name="nameUr" required dir="rtl" className={inputClass} placeholder="اردو نام" />
					<input name="nameRoman" required className={inputClass} placeholder="Roman Urdu name" />
					<label className="flex min-h-touch items-center gap-2 text-sm">
						<input
							type="checkbox"
							name="isRestricted"
							className="form-checkbox size-5 rounded text-brand-600"
						/>
						Restricted (every product reviewed)
					</label>
					<div className="md:col-span-2">
						<button type="submit" className={buttonClass}>
							Add category
						</button>
					</div>
				</form>
			</Card>

			<div className="flex justify-end text-sm">
				{params.show === 'all' ? (
					<Link href="/catalog" className="font-semibold text-brand-600 hover:underline">
						Hide switched-off leaves
					</Link>
				) : (
					<Link href="/catalog?show=all" className="font-semibold text-brand-600 hover:underline">
						Show switched-off leaves
					</Link>
				)}
			</div>

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								Category
							</th>
							<th scope="col" className="px-4 py-3">
								Urdu
							</th>
							<th scope="col" className="px-4 py-3">
								Size
							</th>
							<th scope="col" className="px-4 py-3">
								Words
							</th>
							<th scope="col" className="px-4 py-3">
								Products
							</th>
							<th scope="col" className="px-4 py-3">
								Status
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{shown.map((c) => (
							<tr key={c.id} className={c.level === 1 ? 'bg-surface-tint' : undefined}>
								<td
									className="px-4 py-2"
									style={{ paddingInlineStart: `${1 + (c.level - 1) * 1.5}rem` }}>
									<Link
										href={`/catalog/categories/${c.id}`}
										className={`hover:underline ${c.level === 1 ? 'font-bold text-ink-strong' : 'text-brand-700'}`}>
										{c.nameEn}
									</Link>
									{c.isRestricted ? <StatusBadge status="restricted" tone="pending" /> : null}
									<span className="block text-xs text-ink-muted">{c.nameRoman}</span>
								</td>
								<td className="px-4 py-2 text-ink" dir="rtl" lang="ur">
									{c.nameUr}
								</td>
								<td className="px-4 py-2">
									{c.sizeClass}
									{c.requiresVehicle ? (
										<span className="block text-xs text-ink-muted">
											{c.requiresVehicle.toLowerCase()}
										</span>
									) : null}
								</td>
								<td className="px-4 py-2">{c.level === 3 ? c.keywordCount : ''}</td>
								<td className="px-4 py-2">{c.productCount || ''}</td>
								<td className="px-4 py-2">
									<form action={toggleCategoryAction} className="flex items-center gap-2">
										<input type="hidden" name="id" value={c.id} />
										<input type="hidden" name="isActive" value={c.isActive ? 'false' : 'true'} />
										<StatusBadge
											status={c.isActive ? 'on' : 'off'}
											tone={c.isActive ? 'done' : 'neutral'}
										/>
										<button
											type="submit"
											className="text-xs font-semibold text-brand-600 hover:underline">
											{c.isActive ? 'Switch off' : 'Switch on'}
										</button>
									</form>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}
