/**
 * Shops (docs/plan/11 §2 Shops, audit finding ADM-002): every shop in the staff member's districts,
 * searchable by name or the owner's phone number, with its status and why it is paused.
 */
import type { AdminShopPage } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClass, inputClass, PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { PAUSE_SOURCE } from './labels';

export const metadata: Metadata = { title: 'Shops' };

const TABS = [
	{ key: 'all', label: 'All shops', status: undefined },
	{ key: 'active', label: 'Active', status: 'ACTIVE' },
	{ key: 'paused', label: 'Paused', status: 'SUSPENDED' },
	{ key: 'pending', label: 'Waiting for approval', status: 'PENDING_VERIFICATION' },
	{ key: 'closed', label: 'Closed', status: 'CLOSED' },
] as const;

export default async function ShopsPage({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; q?: string; cursor?: string }>;
}) {
	const session = await requirePermission('orders.view');
	const params = await searchParams;
	const tab = TABS.find((t) => t.key === params.tab) ?? TABS[0];
	const q = (params.q ?? '').trim().slice(0, 100);
	const query = new URLSearchParams({ limit: '50' });
	if (tab.status) query.set('status', tab.status);
	if (q) query.set('q', q);
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const page = await staffApi<AdminShopPage>(session, `/admin/shops?${query}`);
	const link = (extra: Record<string, string>) =>
		`/shops?${new URLSearchParams({ tab: tab.key, ...(q ? { q } : {}), ...extra })}`;

	return (
		<div className="space-y-6">
			<PageHeader
				title="Shops"
				intro="Every shop in your districts. Open one to see its orders, bills and reviews, or to pause it. A paused shop disappears from the buyer app at once; its running orders can still be finished."
			/>
			<form role="search" className="flex flex-wrap items-end gap-3">
				<input type="hidden" name="tab" value={tab.key} />
				<label className="text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">
						Shop name or owner number
					</span>
					<input
						name="q"
						defaultValue={q}
						maxLength={100}
						placeholder="Ali Kiryana or 0300 1234567"
						className={inputClass}
					/>
				</label>
				<button type="submit" className={buttonClass}>
					Search
				</button>
			</form>
			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({
					key: t.key,
					label: t.label,
					href: `/shops?${new URLSearchParams({ tab: t.key, ...(q ? { q } : {}) })}`,
				}))}
			/>
			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th className="px-4 py-3">Shop</th>
							<th className="px-4 py-3">Owner</th>
							<th className="px-4 py-3">Status</th>
							<th className="px-4 py-3 text-right">Rating</th>
							<th className="px-4 py-3">Joined</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={5} className="px-4 py-10 text-center text-ink-muted">
									No shops here.
								</td>
							</tr>
						) : (
							page.items.map((s) => (
								<tr key={s.id} className="hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/shops/${s.id}`}
											className="font-semibold text-brand-700 hover:underline">
											{s.name}
										</Link>
										<span className="block text-xs text-ink-muted">
											{s.nameUr ? `${s.nameUr} · ` : ''}
											{s.districtName}
										</span>
									</td>
									<td className="px-4 py-3">
										{s.ownerName ?? '—'}
										<span className="block font-mono text-xs text-ink-muted">
											{s.ownerPhoneMasked}
										</span>
									</td>
									<td className="px-4 py-3">
										<StatusBadge status={s.status} />
										<span className="block text-xs text-ink-muted">
											{s.suspensionSource
												? `paused ${PAUSE_SOURCE[s.suspensionSource] ?? ''}`
												: s.status === 'ACTIVE'
													? s.isOpenNow
														? 'open now'
														: 'closed now'
													: ''}
										</span>
									</td>
									<td className="px-4 py-3 text-right">
										{s.ratingCount ? `${s.ratingAvg.toFixed(1)} ★ (${s.ratingCount})` : '—'}
									</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink-muted">
										{pkTime.format(new Date(s.createdAt))}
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
						href={link({ cursor: page.nextCursor })}
						className="font-semibold text-brand-600 hover:underline">
						More →
					</Link>
				</div>
			) : null}
		</div>
	);
}
