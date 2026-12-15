import type { OrderStatus } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh } from '@/components/auto-refresh';
import { formatPaisa, Notice, PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { ALERT_LABELS } from '@/lib/alerts';

export const metadata: Metadata = { title: 'Orders' };

type Item = {
	id: string;
	orderNo: string;
	status: OrderStatus;
	shopName: string;
	itemsCount: number;
	totalPaisa: number;
	placedAt: string;
	districtName: string;
	fulfilment: string;
	minutesInStatus: number;
	stuck: boolean;
	needsAction: string[];
};

const BOARD: { status: OrderStatus; label: string }[] = [
	{ status: 'PLACED', label: 'Waiting for shop' },
	{ status: 'CONFIRMED', label: 'Being packed' },
	{ status: 'READY_FOR_PICKUP', label: 'Packed' },
	{ status: 'OUT_FOR_DELIVERY', label: 'On the way' },
	{ status: 'DELIVERY_FAILED', label: 'Delivery failed' },
	{ status: 'DELIVERED', label: 'Delivered' },
];

export default async function OrdersPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string; stuck?: string; cursor?: string }>;
}) {
	const session = await requirePermission('orders.view');
	const params = await searchParams;
	const query = new URLSearchParams({ limit: '30' });
	if (params.status && /^[A-Z_]+$/.test(params.status)) query.set('status', params.status);
	if (params.stuck === 'true') query.set('stuck', 'true');
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const [counts, page] = await Promise.all([
		staffApi<Record<string, number>>(session, '/admin/orders/counts'),
		staffApi<{ items: Item[]; nextCursor: string | null }>(session, `/admin/orders?${query}`),
	]);
	const active = params.stuck === 'true' ? 'stuck' : (params.status ?? 'all');

	return (
		<div className="space-y-6">
			<AutoRefresh seconds={10} />
			<PageHeader
				title="Orders"
				intro="Live board — refreshes every 10 seconds. “Stuck” means an order has waited longer than it should in its current step."
			/>

			<div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
				<Link
					href="/orders?stuck=true"
					className={`rounded-xl border p-4 shadow-card ${counts.STUCK || counts.NEEDS_ACTION ? 'border-status-problem-fg bg-status-problem-bg' : 'border-surface-line bg-white'}`}>
					<span className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
						Stuck
					</span>
					<span
						className={`text-3xl font-bold ${counts.STUCK ? 'text-status-problem-fg' : 'text-ink-strong'}`}>
						{counts.STUCK ?? 0}
					</span>
					{counts.NEEDS_ACTION ? (
						<span className="block text-xs font-semibold text-status-problem-fg">
							+ {counts.NEEDS_ACTION} need action
						</span>
					) : null}
				</Link>
				{BOARD.map((b) => (
					<Link
						key={b.status}
						href={`/orders?status=${b.status}`}
						className="rounded-xl border border-surface-line bg-white p-4 shadow-card hover:bg-surface-soft">
						<span className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
							{b.label}
						</span>
						<span className="text-3xl font-bold text-ink-strong">{counts[b.status] ?? 0}</span>
					</Link>
				))}
			</div>

			<Tabs
				active={active}
				items={[
					{ key: 'all', label: 'All', href: '/orders' },
					{ key: 'stuck', label: 'Stuck', href: '/orders?stuck=true' },
					...BOARD.map((b) => ({
						key: b.status,
						label: b.label,
						href: `/orders?status=${b.status}`,
					})),
					{ key: 'CANCELLED', label: 'Cancelled', href: '/orders?status=CANCELLED' },
				]}
			/>

			{counts.STUCK ? (
				<Notice>
					{counts.STUCK} order(s) need attention. Open them and call the shop or buyer.
				</Notice>
			) : null}
			{counts.NEEDS_ACTION ? (
				<Notice>
					{counts.NEEDS_ACTION} order(s) need staff action now: a shop owner or rider was stopped
					while the order was running. Open them under Stuck.
				</Notice>
			) : null}

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								Order
							</th>
							<th scope="col" className="px-4 py-3">
								Shop
							</th>
							<th scope="col" className="px-4 py-3">
								Status
							</th>
							<th scope="col" className="px-4 py-3">
								In status
							</th>
							<th scope="col" className="px-4 py-3">
								Items
							</th>
							<th scope="col" className="px-4 py-3">
								Total
							</th>
							<th scope="col" className="px-4 py-3">
								Placed
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={7} className="px-4 py-10 text-center text-ink-muted">
									No orders here.
								</td>
							</tr>
						) : (
							page.items.map((o) => (
								<tr
									key={o.id}
									className={
										o.stuck || o.needsAction.length
											? 'bg-status-problem-bg/40'
											: 'hover:bg-surface-soft'
									}>
									<td className="px-4 py-3">
										<Link
											href={`/orders/${o.id}`}
											className="font-mono font-semibold text-brand-700 hover:underline">
											{o.orderNo}
										</Link>
										<span className="block text-xs text-ink-muted">{o.districtName}</span>
									</td>
									<td className="px-4 py-3">{o.shopName}</td>
									<td className="px-4 py-3">
										<StatusBadge status={o.status} />
										{o.fulfilment === 'SHOP_DELIVERY' ? (
											<span className="ml-2 text-xs text-ink-muted">shop delivers</span>
										) : null}
										{o.needsAction.map((k) => (
											<span key={k} className="block text-xs font-semibold text-status-problem-fg">
												{ALERT_LABELS[k] ?? k}
											</span>
										))}
									</td>
									<td
										className={`whitespace-nowrap px-4 py-3 ${o.stuck ? 'font-bold text-status-problem-fg' : ''}`}>
										{o.minutesInStatus} min{o.stuck ? ' — stuck' : ''}
									</td>
									<td className="px-4 py-3">{o.itemsCount}</td>
									<td className="whitespace-nowrap px-4 py-3">{formatPaisa(o.totalPaisa)}</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink-muted">
										{pkTime.format(new Date(o.placedAt))}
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
						href={`/orders?${new URLSearchParams({ ...(params.status ? { status: params.status } : {}), cursor: page.nextCursor })}`}
						className="font-semibold text-brand-600 hover:underline">
						Older →
					</Link>
				</div>
			) : null}
		</div>
	);
}
