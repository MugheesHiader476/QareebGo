/** One shop bill: its orders, the payment the shop reported, and confirm / send back / forgive. */
import type { BillStatementView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Card, formatPaisa, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { BillForms } from '../../forms';

export const metadata: Metadata = { title: 'Bill' };

type Detail = BillStatementView & {
	shop: { id: string; name: string };
	shopBalancePaisa: number;
	proofFileId: string | null;
};

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('finance.deposits');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let d: Detail;
	try {
		d = await staffApi<Detail>(session, `/admin/bills/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const b = d.bill;
	const open = b.status === 'ISSUED' || b.status === 'PAYMENT_SUBMITTED';

	return (
		<div className="space-y-6">
			<PageHeader
				title={`${d.shop.name} · ${b.periodStart} – ${b.periodEnd}`}
				back={{ href: '/finance', label: 'Finance' }}
				intro={
					<>
						<StatusBadge
							status={b.overdue ? 'OVERDUE' : b.status}
							tone={b.overdue ? 'problem' : undefined}
						/>{' '}
						· due {b.dueDate} · shop owes now {formatPaisa(Math.max(0, d.shopBalancePaisa))}
					</>
				}
			/>
			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Bill">
						<dl className="grid gap-3 text-sm sm:grid-cols-4">
							<div>
								<dt className="text-ink-muted">Orders</dt>
								<dd className="font-semibold">{b.ordersCount}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Commission</dt>
								<dd className="font-semibold">{formatPaisa(b.commissionPaisa)}</dd>
							</div>
							<div>
								<dt className="text-ink-muted">Delivery share</dt>
								<dd className="font-semibold">{formatPaisa(b.deliveryCutPaisa)}</dd>
							</div>
							{b.carriedPaisa ? (
								<div>
									<dt className="text-ink-muted">From earlier weeks</dt>
									<dd className="font-semibold">{formatPaisa(b.carriedPaisa)}</dd>
								</div>
							) : null}
							<div>
								<dt className="text-ink-muted">Total</dt>
								<dd className="text-lg font-bold">{formatPaisa(b.amountPaisa)}</dd>
							</div>
						</dl>
					</Card>
					<Card title="Lines">
						<table className="min-w-full text-sm">
							<tbody className="divide-y divide-surface-line">
								{d.lines.map((l, i) => (
									<tr key={`${l.at}-${i}`}>
										<td className="py-2">{l.orderNo ?? l.memo ?? l.kind}</td>
										<td className="py-2 text-ink-muted">
											{l.kind.replaceAll('_', ' ').toLowerCase()}
										</td>
										<td className="py-2 text-ink-muted">{pkTime.format(new Date(l.at))}</td>
										<td className="py-2 text-right">{formatPaisa(l.amountPaisa)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</Card>
				</div>
				<div className="space-y-6">
					<Card title="Payment">
						{b.payment ? (
							<p className="text-sm">
								{b.payment.method.toLowerCase()} · reference{' '}
								<strong>{b.payment.referenceNo}</strong> · sent{' '}
								{pkTime.format(new Date(b.payment.submittedAt))}
								{b.payment.hasProof ? (
									<>
										{' · '}
										<a
											href={`/bill-proof/${b.id}`}
											target="_blank"
											rel="noreferrer"
											className="text-brand-600 hover:underline">
											open screenshot
										</a>
									</>
								) : null}
							</p>
						) : (
							<p className="text-sm text-ink-muted">The shop has not reported a payment yet.</p>
						)}
						{b.paidAt ? (
							<p className="mt-2 text-sm">Confirmed {pkTime.format(new Date(b.paidAt))}.</p>
						) : null}
					</Card>
					{open ? (
						<Card title="Decide">
							<BillForms
								billId={b.id}
								amountRupees={b.amountPaisa / 100}
								submitted={b.status === 'PAYMENT_SUBMITTED'}
							/>
						</Card>
					) : null}
				</div>
			</div>
		</div>
	);
}
