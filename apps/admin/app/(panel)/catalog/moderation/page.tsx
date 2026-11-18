import type { AdminCategoryView, ReviewQueueItem } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
	buttonClass,
	dangerButtonClass,
	formatPaisa,
	inputClass,
	PageHeader,
	secondaryButtonClass,
	selectClass,
	StatusBadge,
	Tabs,
} from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { approveProductAction, recategoriseProductAction, rejectProductAction } from '../actions';
import { CatalogTabs } from '../tabs';

export const metadata: Metadata = { title: 'Product review' };

const FLAGS: Record<string, string> = {
	PRICE_OUTLIER: 'Price is far from what other shops charge for this item',
};

export default async function ModerationPage({
	searchParams,
}: {
	searchParams: Promise<{ kind?: string; cursor?: string; notice?: string; error?: string }>;
}) {
	const session = await requirePermission('catalog.manage');
	const params = await searchParams;
	const kind = params.kind === 'flagged' ? 'flagged' : 'pending';
	const query = new URLSearchParams({ kind, limit: '20' });
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const [page, categories] = await Promise.all([
		staffApi<{ items: ReviewQueueItem[]; nextCursor: string | null }>(
			session,
			`/admin/products/review-queue?${query}`,
		),
		staffApi<{ items: AdminCategoryView[] }>(session, '/admin/categories'),
	]);
	const leaves = categories.items.filter((c) => c.level === 3 && c.isActive);

	return (
		<div className="space-y-6">
			<PageHeader
				title="Product review"
				intro="Products in restricted categories (medicines, first aid, pesticides) wait here before buyers see them. Flagged products are already listed but look unusual."
			/>
			<CatalogTabs active="moderation" notice={params.notice} error={params.error} />
			<Tabs
				active={kind}
				items={[
					{
						key: 'pending',
						label: 'Waiting for approval',
						href: '/catalog/moderation?kind=pending',
					},
					{ key: 'flagged', label: 'Flagged', href: '/catalog/moderation?kind=flagged' },
				]}
			/>

			{page.items.length === 0 ? (
				<p className="rounded-xl border border-surface-line bg-white p-10 text-center text-ink-muted shadow-card">
					Nothing to review.
				</p>
			) : (
				<ul className="space-y-4">
					{page.items.map((p) => (
						<li
							key={p.id}
							className="grid gap-4 rounded-xl border border-surface-line bg-white p-4 shadow-card lg:grid-cols-[8rem_1fr_22rem]">
							{p.images[0]?.thumbUrl ? (
								// eslint-disable-next-line @next/next/no-img-element -- public product photo from the CDN
								<img
									src={p.images[0].thumbUrl}
									alt=""
									className="size-32 rounded-lg object-cover"
								/>
							) : (
								<div className="flex size-32 items-center justify-center rounded-lg bg-surface-soft text-xs text-ink-muted">
									No photo
								</div>
							)}
							<div className="space-y-1 text-sm">
								<p className="text-base font-bold text-ink-strong">{p.name}</p>
								{p.nameUr ? <p dir="rtl">{p.nameUr}</p> : null}
								<p>
									{formatPaisa(p.pricePaisa)}
									{p.unitLabel ? ` · ${p.unitLabel}` : ''} · <StatusBadge status={p.status} />
								</p>
								<p className="text-ink-muted">
									{p.shopName} · <code className="text-xs">{p.categoryPath}</code>
								</p>
								{p.flagReason ? (
									<p className="text-status-pending-fg">
										{FLAGS[p.flagReason] ?? p.flagReason}
										{p.medianPaisa ? ` (usual: ${formatPaisa(p.medianPaisa)})` : ''}
									</p>
								) : null}
								{p.description ? <p className="text-ink">{p.description}</p> : null}
							</div>
							<div className="space-y-3">
								<form action={approveProductAction}>
									<input type="hidden" name="id" value={p.id} />
									<input type="hidden" name="kind" value={kind} />
									<button type="submit" className={buttonClass}>
										{kind === 'pending' ? 'Approve' : 'Looks fine'}
									</button>
								</form>
								<form action={recategoriseProductAction} className="flex gap-2">
									<input type="hidden" name="id" value={p.id} />
									<input type="hidden" name="kind" value={kind} />
									<select
										name="categoryId"
										defaultValue={p.categoryId}
										className={selectClass}
										aria-label="Move to category">
										{leaves.map((c) => (
											<option key={c.id} value={c.id}>
												{c.nameEn}
											</option>
										))}
									</select>
									<button type="submit" className={secondaryButtonClass}>
										Move
									</button>
								</form>
								<form action={rejectProductAction} className="space-y-2">
									<input type="hidden" name="id" value={p.id} />
									<input type="hidden" name="kind" value={kind} />
									<input
										name="note"
										required
										minLength={3}
										maxLength={500}
										className={inputClass}
										placeholder="Reason the shop will see"
									/>
									<button type="submit" className={dangerButtonClass}>
										Reject
									</button>
								</form>
							</div>
						</li>
					))}
				</ul>
			)}
			{page.nextCursor ? (
				<div className="text-right">
					<Link
						href={`/catalog/moderation?${new URLSearchParams({ kind, cursor: page.nextCursor })}`}
						className="font-semibold text-brand-600 hover:underline">
						More →
					</Link>
				</div>
			) : null}
		</div>
	);
}
