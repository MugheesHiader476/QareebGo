/** One rider (docs/plan/11 Riders): limits, cash held, decline/strike record, recent jobs, actions. */
import type { AdminRiderDetail } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OsmMap } from '@/components/osm-map';
import { Card, formatPaisa, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { RiderStatusForm } from '../../forms';

export const metadata: Metadata = { title: 'Rider' };

export default async function RiderPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('orders.view');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let r: AdminRiderDetail;
	try {
		r = await staffApi<AdminRiderDetail>(session, `/admin/riders/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const declineRate = r.offersCount ? Math.round((r.declineCount / r.offersCount) * 100) : 0;

	return (
		<div className="space-y-6">
			<PageHeader
				title={r.name ?? 'Rider'}
				back={{ href: '/deliveries', label: 'Riders & delivery' }}
				intro={
					<>
						<StatusBadge status={r.status} /> · {r.availability.toLowerCase().replace('_', ' ')} ·{' '}
						{r.phoneMasked} · {r.districtName}
					</>
				}
			/>
			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Work">
						<dl className="grid gap-3 text-sm sm:grid-cols-3">
							<div>
								<dt className="text-ink-muted">Vehicle</dt>
								<dd className="font-semibold">{`${r.vehicleClass.toLowerCase()} · ${r.vehicleNumber ?? '—'}`}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Level</dt>
								<dd className="font-semibold">{r.trustTier.toLowerCase()}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Delivered</dt>
								<dd className="font-semibold">{r.completedCount}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Rating</dt>
								<dd className="font-semibold">
									{r.ratingCount
										? `${r.ratingAvg.toFixed(1)} ★ (${r.ratingCount})`
										: 'no ratings yet'}
								</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Offers ignored</dt>
								<dd className="font-semibold">{`${r.declineCount} of ${r.offersCount} (${declineRate} %)`}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Cash held / limit</dt>
								<dd className="font-semibold">{`${formatPaisa(r.cashInHandPaisa)} / ${formatPaisa(r.cashLimitPaisa)}`}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Max parcel value</dt>
								<dd className="font-semibold">{formatPaisa(r.maxParcelValuePaisa)}</dd>
							</div>
						</dl>
					</Card>
					{r.lastLocation ? (
						<Card title={`Last position · ${pkTime.format(new Date(r.lastLocation.at))}`}>
							<OsmMap
								height={240}
								markers={[{ ...r.lastLocation, color: '#f97316', label: r.name ?? 'Rider' }]}
							/>
						</Card>
					) : null}
					<Card title="Recent jobs">
						<table className="min-w-full text-sm">
							<tbody className="divide-y divide-surface-line">
								{r.recentJobs.length === 0 ? (
									<tr>
										<td className="py-3 text-ink-muted">No jobs yet.</td>
									</tr>
								) : (
									r.recentJobs.map((j) => (
										<tr key={j.deliveryId}>
											<td className="py-2 font-semibold">{j.orderNo}</td>
											<td className="py-2">{j.shopName}</td>
											<td className="py-2">
												<StatusBadge status={j.status} />
											</td>
											<td className="py-2 text-right">{formatPaisa(j.riderFeePaisa)}</td>
											<td className="py-2 text-right text-ink-muted">
												{pkTime.format(new Date(j.at))}
											</td>
										</tr>
									))
								)}
							</tbody>
						</table>
					</Card>
				</div>
				<div className="space-y-6">
					<Card title="Strikes">
						{r.strikes.length ? (
							<ul className="space-y-1 text-sm">
								{r.strikes.map((s, i) => (
									<li key={`${s.at}-${i}`}>
										{pkTime.format(new Date(s.at))} · {s.reason.replaceAll('_', ' ').toLowerCase()}
									</li>
								))}
							</ul>
						) : (
							<p className="text-sm text-ink-muted">No strikes.</p>
						)}
						<p className="mt-2 text-xs text-ink-muted">
							3 strikes in 7 days suspend the rider automatically.
						</p>
					</Card>
					<Card title="Change">
						<RiderStatusForm
							riderId={r.id}
							status={r.status}
							tier={r.trustTier}
							canSuspend={session.admin.permissions.includes('users.suspend')}
						/>
					</Card>
				</div>
			</div>
		</div>
	);
}
