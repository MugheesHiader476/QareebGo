/**
 * One shop (docs/plan/11 §2 Shops): status and why it is paused, owner account, reliability,
 * unpaid bills, recent orders and reviews — with pause / restore (users.suspend), hide a review
 * (tickets.manage) and credit / charge (finance.refunds). The API checks each permission again.
 */
import type { AdminShopDetail } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, formatPaisa, Notice, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { AdjustmentForm, HideReviewButton, ShopStatusForm } from '../forms';
import { PAUSE_SOURCE } from '../labels';

export const metadata: Metadata = { title: 'Shop' };

const percent = (bps: number | null) => (bps === null ? '—' : `${(bps / 100).toFixed(1)} %`);

export default async function ShopPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('orders.view');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let s: AdminShopDetail;
	try {
		s = await staffApi<AdminShopDetail>(session, `/admin/shops/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const can = session.admin.permissions;
	const paused = s.status === 'SUSPENDED';
	const canPause = can.includes('users.suspend') && (s.status === 'ACTIVE' || paused);

	return (
		<div className="space-y-6">
			<PageHeader
				title={s.name}
				back={{ href: '/shops', label: 'Shops' }}
				intro={
					<>
						<StatusBadge status={s.status} /> · {s.districtName}
						{s.nameUr ? ` · ${s.nameUr}` : ''}
					</>
				}
			/>
			{paused ? (
				<Notice>
					{`Paused ${PAUSE_SOURCE[s.suspensionSource ?? ''] ?? ''}${s.suspendedAt ? ` on ${pkTime.format(new Date(s.suspendedAt))}` : ''}${s.suspensionReason ? ` — “${s.suspensionReason}”` : ''}. Buyers cannot see it; running orders can still be finished.`}
				</Notice>
			) : null}
			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Shop">
						<dl className="grid gap-3 text-sm sm:grid-cols-3">
							<div>
								<dt className="text-ink-muted">Owner</dt>
								<dd className="font-semibold">
									{s.ownerName ?? '—'} <span className="font-mono">{s.ownerPhoneMasked}</span>
								</dd>
								<dd className="text-xs">
									account <StatusBadge status={s.ownerStatus} />
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Type</dt>
								<dd className="font-semibold">
									{s.shopType?.replaceAll('_', ' ').toLowerCase() ?? '—'}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Open now</dt>
								<dd className="font-semibold">
									{s.isOpenNow
										? 'Yes'
										: s.isOpen
											? 'No (outside hours)'
											: 'No (owner paused orders)'}
								</dd>
							</div>
							<div className="sm:col-span-2">
								<dt className="text-ink-muted">Address</dt>
								<dd className="font-semibold">
									{[s.landmarkText, s.addressText].filter(Boolean).join(' · ') || '—'}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Holiday</dt>
								<dd className="font-semibold">
									{s.holiday ? `${s.holiday.from} → ${s.holiday.to}` : 'None'}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Delivered (30 days)</dt>
								<dd className="font-semibold">{s.deliveredCount}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Orders kept (30 days)</dt>
								<dd className="font-semibold">{percent(s.acceptanceRateBps)}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Auto-accept</dt>
								<dd className="font-semibold">{s.autoAccept ? 'On' : 'Off'}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Rating</dt>
								<dd className="font-semibold">
									{s.ratingCount
										? `${s.ratingAvg.toFixed(1)} ★ (${s.ratingCount})`
										: 'no ratings yet'}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Products on sale</dt>
								<dd className="font-semibold">{s.activeProducts}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Unpaid bills</dt>
								<dd className="font-semibold">
									{s.unpaidBills.count
										? `${s.unpaidBills.count} · ${formatPaisa(s.unpaidBills.amountPaisa)}`
										: 'None'}
								</dd>
							</div>
						</dl>
					</Card>
					<Card title="Recent orders">
						<table className="min-w-full text-sm">
							<tbody className="divide-y divide-surface-line">
								{s.recentOrders.length === 0 ? (
									<tr>
										<td className="py-3 text-ink-muted">No orders yet.</td>
									</tr>
								) : (
									s.recentOrders.map((o) => (
										<tr key={o.id}>
											<td className="py-2">
												<Link
													href={`/orders/${o.id}`}
													className="font-semibold text-brand-700 hover:underline">
													{o.orderNo}
												</Link>
											</td>
											<td className="py-2">
												<StatusBadge status={o.status} />
											</td>
											<td className="py-2 text-right">{formatPaisa(o.totalPaisa)}</td>
											<td className="py-2 text-right text-ink-muted">
												{pkTime.format(new Date(o.placedAt))}
											</td>
										</tr>
									))
								)}
							</tbody>
						</table>
					</Card>
					<Card title="Reviews">
						{s.reviews.length === 0 ? (
							<p className="text-sm text-ink-muted">No reviews yet.</p>
						) : (
							<ul className="divide-y divide-surface-line text-sm">
								{s.reviews.map((r) => (
									<li key={r.id} className="flex items-start justify-between gap-4 py-3">
										<div className={r.hidden ? 'opacity-60' : undefined}>
											<p className="font-semibold">
												{`${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}`} ·{' '}
												{r.authorFirstName ?? 'Buyer'} · {pkTime.format(new Date(r.createdAt))}
												{r.hidden ? ' · hidden' : ''}
											</p>
											{r.tags.length ? (
												<p className="text-xs text-ink-muted">
													{r.tags.map((x) => x.replaceAll('_', ' ').toLowerCase()).join(', ')}
												</p>
											) : null}
											{r.comment ? <p className="mt-1">{r.comment}</p> : null}
										</div>
										{can.includes('tickets.manage') ? (
											<HideReviewButton shopId={s.id} reviewId={r.id} hidden={r.hidden} />
										) : null}
									</li>
								))}
							</ul>
						)}
					</Card>
				</div>
				<div className="space-y-6">
					<Card title={paused ? 'Restore shop' : 'Pause shop'}>
						{canPause ? (
							<>
								<p className="mb-3 text-sm text-ink-muted">
									{paused
										? 'Buyers see the shop again at once and the owner is told.'
										: 'The shop leaves the buyer app at once and takes no new orders. The owner is told and can still finish running orders. It stays paused until staff restore it, even if the owner’s account is restored.'}
								</p>
								<ShopStatusForm
									shopId={s.id}
									paused={paused}
									ownerActive={s.ownerStatus === 'ACTIVE'}
								/>
							</>
						) : (
							<p className="text-sm text-ink-muted">
								{can.includes('users.suspend')
									? 'Only an approved shop can be paused.'
									: 'Your role cannot pause shops.'}
							</p>
						)}
					</Card>
					<Card title="Bills">
						{s.recentBills.length === 0 ? (
							<p className="text-sm text-ink-muted">No bills yet.</p>
						) : (
							<ul className="space-y-1 text-sm">
								{s.recentBills.map((b) => (
									<li key={b.id} className="flex justify-between gap-2">
										<span>{`${b.periodStart} → ${b.periodEnd}`}</span>
										<span>
											{formatPaisa(b.amountPaisa)} <StatusBadge status={b.status} />
										</span>
									</li>
								))}
							</ul>
						)}
					</Card>
					{can.includes('finance.refunds') ? (
						<Card title="Credit or charge">
							<p className="mb-3 text-sm text-ink-muted">
								For a refund QareebGo owes the shop, or a charge it missed. It appears on the shop’s
								next Monday bill.
							</p>
							<AdjustmentForm shopId={s.id} />
						</Card>
					) : null}
				</div>
			</div>
		</div>
	);
}
