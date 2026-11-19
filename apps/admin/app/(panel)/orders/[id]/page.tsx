import type { AdminOrderDetail } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/auto-refresh';
import { Card, formatPaisa, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { CancelOrderForm } from './cancel-form';

export const metadata: Metadata = { title: 'Order' };

const STEP_LABEL: Record<string, string> = {
	PLACED: 'Placed by buyer',
	CONFIRMED: 'Accepted by shop',
	REJECTED: 'Rejected by shop',
	READY_FOR_PICKUP: 'Packed',
	OUT_FOR_DELIVERY: 'Out for delivery',
	DELIVERED: 'Delivered',
	DELIVERY_FAILED: 'Delivery failed',
	RETURNED: 'Returned to shop',
	COMPLETED: 'Completed',
	CANCELLED: 'Cancelled',
	DISPUTED: 'Problem reported',
};

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('orders.view');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let o: AdminOrderDetail;
	try {
		o = await staffApi<AdminOrderDetail>(session, `/admin/orders/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const canManage = session.admin.permissions.includes('orders.manage');

	return (
		<div className="space-y-6">
			<AutoRefresh seconds={15} />
			<PageHeader
				title={o.orderNo}
				back={{ href: '/orders', label: 'Orders' }}
				intro={
					<>
						<StatusBadge status={o.status} /> · {o.districtName} · placed{' '}
						{pkTime.format(new Date(o.placedAt))}
					</>
				}
			/>
			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Items">
						<table className="min-w-full text-sm">
							<tbody className="divide-y divide-surface-line">
								{o.items.map((i) => (
									<tr key={i.productId}>
										<td className="py-2">
											{i.name}
											{i.unitLabel ? (
												<span className="ml-2 text-xs text-ink-muted">{i.unitLabel}</span>
											) : null}
										</td>
										<td className="py-2 text-right">× {i.quantity}</td>
										<td className="py-2 text-right">{formatPaisa(i.lineTotalPaisa)}</td>
									</tr>
								))}
								<tr>
									<td className="py-2 text-ink-muted" colSpan={2}>
										Delivery ({o.vehicleClass?.toLowerCase() ?? '—'},{' '}
										{o.distanceM ? `${(o.distanceM / 1000).toFixed(1)} km` : '—'})
									</td>
									<td className="py-2 text-right">{formatPaisa(o.deliveryFeePaisa)}</td>
								</tr>
								<tr className="font-bold">
									<td className="py-2" colSpan={2}>
										Total (cash on delivery)
									</td>
									<td className="py-2 text-right">{formatPaisa(o.totalPaisa)}</td>
								</tr>
								<tr>
									<td className="py-2 text-ink-muted" colSpan={2}>
										QareebGo commission
									</td>
									<td className="py-2 text-right text-ink-muted">
										{formatPaisa(o.commissionPaisa)}
									</td>
								</tr>
							</tbody>
						</table>
					</Card>
					<Card title="History">
						<ol className="space-y-3">
							{o.timeline.map((e, i) => (
								<li key={`${e.at}-${i}`} className="flex gap-3 text-sm">
									<span className="mt-1 size-2.5 shrink-0 rounded-full bg-brand-600" aria-hidden />
									<span>
										<span className="font-semibold text-ink-strong">
											{STEP_LABEL[e.toStatus] ?? e.toStatus}
										</span>
										<span className="ml-2 text-ink-muted">
											{pkTime.format(new Date(e.at))} · by {e.actorType.toLowerCase()}
											{e.reason ? ` · ${e.reason.replaceAll('_', ' ').toLowerCase()}` : ''}
										</span>
									</span>
								</li>
							))}
						</ol>
					</Card>
				</div>
				<div className="space-y-6">
					<Card title="People">
						<dl className="space-y-2 text-sm">
							<div>
								<dt className="text-ink-muted">Shop</dt>
								<dd className="font-semibold text-ink-strong">{o.shop.name}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Buyer</dt>
								<dd className="text-ink-strong">
									{o.buyer.name ?? '—'} · {o.buyer.phoneMasked}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Deliver to</dt>
								<dd className="text-ink-strong">{o.addressText}</dd>
							</div>
							{o.note ? (
								<div>
									<dt className="text-ink-muted">Buyer note</dt>
									<dd className="text-ink-strong">{o.note}</dd>
								</div>
							) : null}
							<div>
								<dt className="text-ink-muted">Delivery</dt>
								<dd className="text-ink-strong">
									{o.fulfilment === 'SHOP_DELIVERY' ? 'Shop delivers' : 'QareebGo rider (from M4)'}
								</dd>
							</div>
						</dl>
					</Card>
					{canManage && o.canCancel ? (
						<Card title="Cancel order">
							<p className="mb-3 text-sm text-ink-muted">
								Stock goes back to the shop. Buyer and shop are notified.
							</p>
							<CancelOrderForm id={o.id} />
						</Card>
					) : null}
				</div>
			</div>
		</div>
	);
}
