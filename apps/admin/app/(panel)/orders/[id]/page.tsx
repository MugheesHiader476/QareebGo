import type { AdminOrderDetail } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/auto-refresh';
import { OsmMap } from '@/components/osm-map';
import { Card, formatPaisa, Notice, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { ALERT_LABELS } from '@/lib/alerts';
import { requirePermission, staffApi } from '@/lib/auth';
import { AssignForm, CashHandoverForm, RedispatchForm } from '../../deliveries/forms';
import { CancelOrderForm } from './cancel-form';
import { OrderMoneyCard } from '@/components/money';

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
	const canReadChat = session.admin.permissions.includes('tickets.manage');
	const d = o.delivery;
	// Free riders for manual assign: online, in this district (the API re-checks vehicle and busy).
	const freeRiders =
		canManage && d?.canAssign
			? (
					await staffApi<{
						items: {
							id: string;
							name: string | null;
							vehicleClass: string;
							vehicleNumber: string | null;
						}[];
					}>(session, '/admin/riders?availability=ONLINE&limit=100')
				).items.map((r) => ({
					id: r.id,
					label: `${r.name ?? '—'} · ${r.vehicleClass.toLowerCase()} · ${r.vehicleNumber ?? ''}`,
				}))
			: [];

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
						{canReadChat ? (
							<>
								{' · '}
								<Link
									href={`/orders/${o.id}/chat`}
									className="font-semibold text-brand-700 hover:underline">
									View chat
								</Link>
							</>
						) : null}
					</>
				}
			/>
			{o.alerts.map((a) => (
				<Notice key={a.kind}>
					{`Needs action: ${ALERT_LABELS[a.kind] ?? a.kind} (since ${pkTime.format(new Date(a.at))}). Call the buyer, then finish the order here.`}
				</Notice>
			))}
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
										Total (buyer pays the shop, or the rider when asked)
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
					<OrderMoneyCard money={o.money} />
					{d ? (
						<Card title={`Rider job — ${d.status.replaceAll('_', ' ').toLowerCase()}`}>
							<dl className="grid gap-3 text-sm sm:grid-cols-3">
								<div>
									<dt className="text-ink-muted">Rider</dt>
									<dd className="font-semibold">
										{d.rider ? (
											<a
												href={`/deliveries/riders/${d.rider.id}`}
												className="text-brand-700 hover:underline">
												{`${d.rider.name ?? '—'} · ${d.rider.phoneMasked}`}
											</a>
										) : (
											'—'
										)}
									</dd>
								</div>
								<div>
									<dt className="text-ink-muted">Parcel</dt>
									<dd className="font-semibold">{`${d.vehicleClass.toLowerCase()} · size ${d.sizeClass} · ${formatPaisa(d.declaredValuePaisa)}`}</dd>
								</div>
								<div>
									<dt className="text-ink-muted">Rider fee / QareebGo cut</dt>
									<dd className="font-semibold">
										{`${formatPaisa(d.riderFeePaisa)} / ${formatPaisa(d.platformCutPaisa)}`}
										{d.bumpPaisa ? ` (incl. ${formatPaisa(d.bumpPaisa)} extra)` : ''}
									</dd>
								</div>
								<div>
									<dt className="text-ink-muted">Cash to collect</dt>
									<dd className="font-semibold">
										{d.cashToCollectPaisa
											? formatPaisa(d.cashToCollectPaisa)
											: 'none — buyer pays the shop'}
										{d.cashCollectedPaisa !== null
											? ` · collected ${formatPaisa(d.cashCollectedPaisa)}`
											: ''}
										{d.cashHandedOverAt
											? ` · given to shop ${pkTime.format(new Date(d.cashHandedOverAt))}`
											: ''}
									</dd>
								</div>
								<div>
									<dt className="text-ink-muted">Search</dt>
									<dd className="font-semibold">
										{d.searchingSince
											? `wave ${d.wave + 1} · since ${pkTime.format(new Date(d.searchingSince))}`
											: '—'}
									</dd>
								</div>
								{d.failureReason ? (
									<div>
										<dt className="text-ink-muted">Problem</dt>
										<dd className="font-semibold">
											{d.failureReason.replaceAll('_', ' ').toLowerCase()}
										</dd>
									</div>
								) : null}
							</dl>
							<div className="mt-4">
								<OsmMap
									height={260}
									markers={[
										{ ...d.pickup, color: '#2563eb', label: 'Shop (pickup)' },
										{ ...d.drop, color: '#16a34a', label: 'Buyer (drop)' },
									]}
									trail={d.trail}
								/>
								<p className="mt-1 text-xs text-ink-muted">
									Blue = shop, green = buyer, orange line = the rider’s GPS trail on this job.
								</p>
							</div>
							<h3 className="mt-5 font-semibold text-ink-strong">Offers</h3>
							{d.offers.length ? (
								<table className="mt-2 min-w-full text-sm">
									<tbody className="divide-y divide-surface-line">
										{d.offers.map((f) => (
											<tr key={f.riderId}>
												<td className="py-1.5">{f.riderName ?? '—'}</td>
												<td className="py-1.5 text-ink-muted">{`wave ${f.wave + 1} · ${(f.distanceM / 1000).toFixed(1)} km`}</td>
												<td className="py-1.5">{f.response.toLowerCase()}</td>
												<td className="py-1.5 text-right text-ink-muted">
													{pkTime.format(new Date(f.sentAt))}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							) : (
								<p className="text-sm text-ink-muted">No rider has been asked yet.</p>
							)}
							<h3 className="mt-5 font-semibold text-ink-strong">Proof photos & calls</h3>
							<ul className="mt-2 space-y-1 text-sm">
								{d.proofs.map((p) => (
									<li key={p.fileId}>
										{`${p.kind.toLowerCase()} photo · ${pkTime.format(new Date(p.at))}${p.lat !== null ? ` · GPS ${p.lat.toFixed(5)}, ${p.lng?.toFixed(5)}` : ''}`}
									</li>
								))}
								{d.calls.map((c, i) => (
									<li key={`${c.at}-${i}`} className="text-ink-muted">
										{`${c.from.toLowerCase()} called ${c.to.toLowerCase()} · ${pkTime.format(new Date(c.at))}`}
									</li>
								))}
								{!d.proofs.length && !d.calls.length ? (
									<li className="text-ink-muted">None yet.</li>
								) : null}
							</ul>
						</Card>
					) : null}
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
					{d && d.history.length ? (
						<Card title="Rider job history">
							<ol className="space-y-3">
								{d.history.map((e, i) => (
									<li key={`${e.at}-${i}`} className="flex gap-3 text-sm">
										<span
											className="mt-1 size-2.5 shrink-0 rounded-full bg-brand-600"
											aria-hidden
										/>
										<span>
											<span className="font-semibold text-ink-strong">
												{`${e.from ? `${e.from.replaceAll('_', ' ').toLowerCase()} → ` : ''}${e.to.replaceAll('_', ' ').toLowerCase()}`}
											</span>
											<span className="ml-2 text-ink-muted">
												{pkTime.format(new Date(e.at))} · by {e.actor.toLowerCase()}
												{e.riderName ? ` · rider ${e.riderName}` : ''}
												{e.previousRiderName && e.previousRiderName !== e.riderName
													? ` · was ${e.previousRiderName}`
													: ''}
												{e.reason ? ` · ${e.reason.replaceAll('_', ' ').toLowerCase()}` : ''}
											</span>
										</span>
									</li>
								))}
							</ol>
						</Card>
					) : null}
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
									{o.fulfilment === 'SHOP_DELIVERY'
										? 'Shop delivers'
										: d
											? 'QareebGo rider'
											: 'QareebGo rider (not requested yet)'}
								</dd>
							</div>
						</dl>
					</Card>
					{canManage && d?.canAssign ? (
						<Card title="Assign a rider">
							<AssignForm deliveryId={d.id} orderId={o.id} riders={freeRiders} />
						</Card>
					) : null}
					{canManage && d?.canRedispatch ? (
						<Card title="Search again">
							<p className="mb-3 text-sm text-ink-muted">
								Takes the job from the current rider (no strike for them) and asks nearby riders
								again.
							</p>
							<RedispatchForm deliveryId={d.id} orderId={o.id} />
						</Card>
					) : null}
					{canManage &&
					d?.status === 'DELIVERED' &&
					(d.cashCollectedPaisa ?? 0) > 0 &&
					!d.cashHandedOverAt ? (
						<Card title="Rider cash to the shop">
							<p className="mb-3 text-sm text-ink-muted">
								{`The rider collected ${formatPaisa(d.cashCollectedPaisa)} and the shop has not confirmed getting it. Use this only after checking with the shop (e.g. a dispute).`}
							</p>
							<CashHandoverForm deliveryId={d.id} orderId={o.id} />
						</Card>
					) : null}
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
