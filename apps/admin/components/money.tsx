/** Money trail pieces for staff pages (D-100): plain names for ledger rows. */
import type { LedgerTransactionView, OrderMoneyTrail } from '@qareebgo/shared';
import Link from 'next/link';
import { Card, formatPaisa, pkTime, StatusBadge } from '@/components/ui';

export const KIND_LABELS: Record<string, string> = {
	ORDER_DELIVERED: 'Order delivered (rider job)',
	SHOP_DELIVERY_COMMISSION: 'Order delivered (shop delivery)',
	SHOP_PAYMENT: 'Shop paid its bill',
	ADJUSTMENT: 'Adjustment by staff',
	REFUND: 'Refund',
	COD_DEPOSIT: 'Cash deposit',
	PAYOUT: 'Payout',
	ONLINE_PAYMENT: 'Online payment',
};

const signed = (paisa: number) =>
	paisa === 0 ? '—' : paisa > 0 ? `+${formatPaisa(paisa)}` : `−${formatPaisa(-paisa)}`;

/** The debit / credit lines of one transaction. */
export function TransactionLines({ tx }: { tx: LedgerTransactionView }) {
	return (
		<ul className="space-y-0.5 text-xs text-ink-muted">
			{tx.lines.map((l, i) => (
				<li key={i} className="flex justify-between gap-3">
					<span>
						{l.direction === 'DEBIT' ? 'Owes / pays: ' : 'Goes to: '}
						{l.label}
					</span>
					<span className="tabular-nums">{formatPaisa(l.amountPaisa)}</span>
				</li>
			))}
		</ul>
	);
}

/** "QareebGo earned" for one transaction: commission + delivery share it added or gave back. */
export const earnedBy = (tx: LedgerTransactionView) => tx.commissionPaisa + tx.deliveryCutPaisa;
export { signed };

const STATE: Record<
	OrderMoneyTrail['state'],
	{ label: string; tone: 'pending' | 'done' | 'neutral' }
> = {
	NOT_YET: { label: 'Charged when delivered', tone: 'pending' },
	CHARGED: { label: 'Charged to the shop', tone: 'done' },
	NONE: { label: 'Nothing due (order ended)', tone: 'neutral' },
};

/** Money card on the staff order page. */
export function OrderMoneyCard({ money }: { money: OrderMoneyTrail }) {
	const state = STATE[money.state];
	return (
		<Card title="Money">
			<div className="mb-4 flex flex-wrap items-center gap-3">
				<StatusBadge status={state.label} tone={state.tone} />
				<span className="text-sm text-ink-muted">
					QareebGo earns{' '}
					<strong className="text-ink-strong">{formatPaisa(money.qareebgoEarnsPaisa)}</strong>
					{money.deliveryCutPaisa > 0
						? ` (commission ${formatPaisa(money.commissionPaisa)} + delivery share ${formatPaisa(money.deliveryCutPaisa)})`
						: ''}
					{money.riderFeePaisa !== null ? ` · rider keeps ${formatPaisa(money.riderFeePaisa)}` : ''}
				</span>
			</div>
			<table className="min-w-full text-sm">
				<thead className="text-left text-xs uppercase text-ink-muted">
					<tr>
						<th className="py-2">Item</th>
						<th className="py-2 text-right">Sold for</th>
						<th className="py-2 text-right">Rate</th>
						<th className="py-2 text-right">Commission</th>
					</tr>
				</thead>
				<tbody className="divide-y divide-surface-line tabular-nums">
					{money.items.map((i) => (
						<tr key={i.productId}>
							<td className="py-2">{i.name}</td>
							<td className="py-2 text-right">{formatPaisa(i.lineTotalPaisa)}</td>
							<td className="py-2 text-right">{(i.commissionBps / 100).toFixed(1)} %</td>
							<td className="py-2 text-right">{formatPaisa(i.commissionPaisa)}</td>
						</tr>
					))}
					<tr className="font-semibold">
						<td className="py-2" colSpan={3}>
							Commission on this order
						</td>
						<td className="py-2 text-right">{formatPaisa(money.commissionPaisa)}</td>
					</tr>
				</tbody>
			</table>

			<h3 className="mt-5 text-sm font-semibold text-ink-strong">Ledger entries</h3>
			{money.postings.length === 0 ? (
				<p className="mt-1 text-sm text-ink-muted">None yet.</p>
			) : (
				<ul className="mt-2 space-y-3">
					{money.postings.map((tx) => (
						<li key={tx.id} className="rounded-xl border border-surface-line p-3">
							<div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
								<span className="font-semibold">{KIND_LABELS[tx.kind] ?? tx.kind}</span>
								<span className="text-ink-muted">
									{pkTime.format(new Date(tx.at))}
									{tx.byStaff ? ` · by ${tx.byStaff}` : ''}
								</span>
							</div>
							<TransactionLines tx={tx} />
						</li>
					))}
				</ul>
			)}

			<h3 className="mt-5 text-sm font-semibold text-ink-strong">Weekly bill</h3>
			{money.bill ? (
				<p className="mt-1 text-sm">
					<Link
						href={`/finance/bills/${money.bill.id}`}
						className="font-semibold text-brand-700 hover:underline">
						{money.bill.periodStart} → {money.bill.periodEnd}
					</Link>{' '}
					· {formatPaisa(money.bill.amountPaisa)} · <StatusBadge status={money.bill.status} />
				</p>
			) : (
				<p className="mt-1 text-sm text-ink-muted">
					{money.state === 'CHARGED' ? 'Goes on the shop’s next Monday bill.' : 'Not on a bill.'}
				</p>
			)}
		</Card>
	);
}
