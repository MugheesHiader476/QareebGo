/**
 * Alerts (D-117, audit API-003): what staff must look at now — a shop that has not seen a new order,
 * stuck orders, no rider found twice, failed deliveries, blocked owners or riders, and failed money
 * checks. The same alerts are emailed once each (within the hourly cap) to the addresses in
 * app settings; the header bell shows how many are open.
 */
import type { AdminAlertList } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, PageHeader, pkTime, secondaryButtonClass } from '@/components/ui';
import { ALERT_LABELS } from '@/lib/alerts';
import { requirePermission, staffApi } from '@/lib/auth';
import { resolveAlertAction } from './actions';

export const metadata: Metadata = { title: 'Alerts' };

export default async function AlertsPage() {
	const session = await requirePermission('orders.view');
	const canResolve = session.admin.permissions.includes('orders.manage');
	const list = await staffApi<AdminAlertList>(session, '/admin/alerts');

	return (
		<div className="space-y-6">
			<PageHeader
				title="Alerts"
				intro="Orders and checks that need a person now. Each alert is emailed once; open the order, act, then mark it handled."
			/>
			<Card title={`${list.open} open`}>
				{list.items.length ? (
					<ul className="divide-y divide-surface-line">
						{list.items.map((a) => (
							<li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
								<div className="min-w-0">
									<p className="font-semibold text-ink-strong">{ALERT_LABELS[a.kind] ?? a.kind}</p>
									<p className="text-sm text-ink-muted">
										{pkTime.format(new Date(a.at))}
										{a.orderId && a.orderNo ? (
											<>
												{' · '}
												<Link
													href={`/orders/${a.orderId}`}
													className="font-semibold text-brand-700 underline">
													Order {a.orderNo}
												</Link>
											</>
										) : (
											<>
												{' · '}
												<Link href="/finance" className="font-semibold text-brand-700 underline">
													Money checks
												</Link>
											</>
										)}
										{a.emailed ? ' · emailed' : ' · not emailed'}
									</p>
								</div>
								{canResolve ? (
									<form action={resolveAlertAction}>
										<input type="hidden" name="alertId" value={a.id} />
										<button type="submit" className={secondaryButtonClass}>
											Mark handled
										</button>
									</form>
								) : null}
							</li>
						))}
					</ul>
				) : (
					<p className="text-sm text-ink-muted">Nothing needs a person right now.</p>
				)}
			</Card>
		</div>
	);
}
