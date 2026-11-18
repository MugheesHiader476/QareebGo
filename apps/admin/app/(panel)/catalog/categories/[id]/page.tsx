import type { AdminCategoryView, KeywordView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buttonClass, Card, inputClass, PageHeader, selectClass } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { addKeywordAction, removeKeywordAction, updateCategoryAction } from '../../actions';
import { CatalogTabs } from '../../tabs';

export const metadata: Metadata = { title: 'Edit category' };

const LANGS = { en: 'English', ur: 'Urdu', roman: 'Roman Urdu' } as const;

export default async function CategoryPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ notice?: string; error?: string }>;
}) {
	const session = await requirePermission('catalog.manage');
	const { id } = await params;
	const notices = await searchParams;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	const { items } = await staffApi<{ items: AdminCategoryView[] }>(session, '/admin/categories');
	const c = items.find((item) => item.id === id);
	if (!c) notFound();
	const keywords =
		c.level === 3
			? (await staffApi<{ items: KeywordView[] }>(session, `/admin/categories/${id}/keywords`))
					.items
			: [];
	const label = 'mb-1 block font-semibold text-ink-strong';

	return (
		<div className="space-y-6">
			<PageHeader
				title={c.nameEn}
				back={{ href: '/catalog', label: 'Categories' }}
				intro={<code className="text-xs">{c.path}</code>}
			/>
			<CatalogTabs active="categories" notice={notices.notice} error={notices.error} />

			<div className="grid gap-6 xl:grid-cols-2">
				<Card title="Details">
					<form action={updateCategoryAction} className="grid gap-3 sm:grid-cols-2">
						<input type="hidden" name="id" value={c.id} />
						<label className="text-sm">
							<span className={label}>English name</span>
							<input name="nameEn" required defaultValue={c.nameEn} className={inputClass} />
						</label>
						<label className="text-sm">
							<span className={label}>Urdu name</span>
							<input
								name="nameUr"
								required
								dir="rtl"
								lang="ur"
								defaultValue={c.nameUr}
								className={inputClass}
							/>
						</label>
						<label className="text-sm">
							<span className={label}>Roman Urdu name</span>
							<input
								name="nameRoman"
								required
								defaultValue={c.nameRoman ?? ''}
								className={inputClass}
							/>
						</label>
						<label className="text-sm">
							<span className={label}>Icon (departments)</span>
							<input
								name="iconKey"
								defaultValue={c.iconKey ?? ''}
								className={inputClass}
								placeholder="e.g. basket"
							/>
						</label>
						<label className="text-sm">
							<span className={label}>Size</span>
							<select name="defaultSizeClass" defaultValue={c.sizeClass} className={selectClass}>
								{['S', 'M', 'L', 'XL'].map((s) => (
									<option key={s}>{s}</option>
								))}
							</select>
						</label>
						<label className="text-sm">
							<span className={label}>Always needs</span>
							<select
								name="requiresVehicle"
								defaultValue={c.requiresVehicle ?? ''}
								className={selectClass}>
								<option value="">— by size —</option>
								<option value="BIKE">Bike</option>
								<option value="RICKSHAW">Loader rickshaw</option>
								<option value="PICKUP">Pickup</option>
							</select>
						</label>
						<label className="text-sm">
							<span className={label}>Commission % (empty = default)</span>
							<input
								name="commissionPercent"
								type="number"
								min="0"
								max="100"
								step="0.01"
								defaultValue={c.commissionBps === null ? '' : c.commissionBps / 100}
								className={inputClass}
							/>
						</label>
						<label className="text-sm">
							<span className={label}>Order</span>
							<input
								name="sortOrder"
								type="number"
								min="0"
								defaultValue={c.sortOrder}
								className={inputClass}
							/>
						</label>
						<label className="flex min-h-touch items-center gap-2 text-sm">
							<input
								type="checkbox"
								name="isRestricted"
								defaultChecked={c.isRestricted}
								className="form-checkbox size-5 rounded text-brand-600"
							/>
							Restricted (every product reviewed)
						</label>
						<label className="flex min-h-touch items-center gap-2 text-sm">
							<input
								type="checkbox"
								name="isActive"
								defaultChecked={c.isActive}
								className="form-checkbox size-5 rounded text-brand-600"
							/>
							Switched on
						</label>
						<div className="sm:col-span-2">
							<button type="submit" className={buttonClass}>
								Save
							</button>
						</div>
					</form>
				</Card>

				{c.level === 3 ? (
					<Card title={`Search words (${keywords.length})`}>
						<p className="mb-3 text-sm text-ink-muted">
							Words shopkeepers type for this category, in English, Urdu and Roman Urdu. Spelling
							variants are matched automatically (cheeni = chini).
						</p>
						<form action={addKeywordAction} className="mb-4 flex flex-wrap gap-2">
							<input type="hidden" name="categoryId" value={c.id} />
							<input
								name="term"
								required
								minLength={2}
								maxLength={60}
								className={`${inputClass} max-w-xs`}
								placeholder="new word"
							/>
							<select name="lang" defaultValue="roman" className={`${selectClass} max-w-40`}>
								{Object.entries(LANGS).map(([k, v]) => (
									<option key={k} value={k}>
										{v}
									</option>
								))}
							</select>
							<button type="submit" className={buttonClass}>
								Add
							</button>
						</form>
						{(['en', 'ur', 'roman'] as const).map((lang) => (
							<div key={lang} className="mb-3">
								<h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted">
									{LANGS[lang]}
								</h3>
								<ul className="flex flex-wrap gap-2">
									{keywords
										.filter((k) => k.lang === lang)
										.map((k) => (
											<li
												key={k.id}
												className="flex items-center gap-1 rounded-full bg-surface-tint px-3 py-1 text-sm">
												<span dir={lang === 'ur' ? 'rtl' : undefined}>{k.term}</span>
												<form action={removeKeywordAction}>
													<input type="hidden" name="id" value={k.id} />
													<input type="hidden" name="categoryId" value={c.id} />
													<button
														type="submit"
														aria-label={`Remove ${k.term}`}
														className="px-1 text-ink-muted hover:text-status-problem-fg">
														×
													</button>
												</form>
											</li>
										))}
								</ul>
							</div>
						))}
					</Card>
				) : null}
			</div>
		</div>
	);
}
