/**
 * Transactions (D-100): every money entry QareebGo's books hold — commission and delivery share
 * charged on delivery, shop bill payments, staff adjustments — newest first, with totals for the
 * filters and a CSV. The ledger is append-only: mistakes are fixed with a new adjustment.
 */
import type { AdminTransactionsPage } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { earnedBy, KIND_LABELS, signed, TransactionLines } from '@/components/money';
import { Card, formatPaisa, inputClass, PageHeader, pkTime, selectClass } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';

export const metadata: Metadata = { title: 'Transactions' };

const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);
const PAGE = 25;

export default async function TransactionsPage({
	searchParams,
}: {
	searchParams: Promise<{
		from?: string;
		to?: string;
		kind?: string;
		shopId?: string;
		cursor?: string;
	}>;
}) {
	const session = await requirePermission('finance.deposits');
	const p = await searchParams;
	const filters = new URLSearchParams();
	if (isDate(p.from)) filters.set('from', p.from as string);
	if (isDate(p.to)) filters.set('to', p.to as string);
	if (p.kind && p.kind in KIND_LABELS) filters.set('kind', p.kind);
	if (isId(p.shopId)) filters.set('shopId', p.shopId as string);
	const query = new URLSearchParams(filters);
	query.set('limit', String(PAGE));
	if (p.cursor && /^\d{1,6}$/.test(p.cursor)) query.set('cursor', p.cursor);
	const data = await staffApi<AdminTransactionsPage>(
		session,
		`/admin/finance/transactions?${query}`,
	);
	const shopName = filters.get('shopId') ? data.items[0]?.shop?.name : null;
	const withFilters = (extra: Record<string, string>) =>
		`/finance/transactions?${new URLSearchParams({ ...Object.fromEntries(filters), ...extra })}`;

	return (
		<div className="space-y-6">
			<PageHeader
				back={{ href: '/finance', label: 'Finance' }}
				title="Transactions"
				intro="Every money entry in QareebGo’s books, newest first. Each delivered order charges the shop QareebGo’s commission (and the delivery share on rider jobs); shops pay these on their Monday bill. Entries are never changed — a mistake is fixed with a new adjustment."
			/>

			<div className="grid gap-4 sm:grid-cols-4">
				{[
					['Transactions', String(data.totals.count)],
					['Commission earned', formatPaisa(data.totals.commissionPaisa)],
					['Delivery share earned', formatPaisa(data.totals.deliveryCutPaisa)],
					['Paid by shops', formatPaisa(data.totals.shopPaymentsPaisa)],
				].map(([label, value]) => (
					<Card key={label}>
						<p className="text-sm text-ink-muted">{label}</p>
						<p className="text-2xl font-bold tabular-nums text-ink-strong">{value}</p>
					</Card>
				))}
			</div>

			<Card title="Filter">
				<form className="flex flex-wrap items-end gap-3" action="/finance/transactions">
					{filters.get('shopId') ? (
						<input type="hidden" name="shopId" value={filters.get('shopId') as string} />
					) : null}
					<label className="text-sm">
						<span className="text-ink-muted">From</span>
						<input
							type="date"
							name="from"
							defaultValue={filters.get('from') ?? ''}
							className={inputClass}
						/>
					</label>
					<label className="text-sm">
						<span className="text-ink-muted">To</span>
						<input
							type="date"
							name="to"
							defaultValue={filters.get('to') ?? ''}
							className={inputClass}
						/>
					</label>
					<label className="text-sm">
						<span className="text-ink-muted">Type</span>
						<select name="kind" defaultValue={filters.get('kind') ?? ''} className={selectClass}>
							<option value="">All types</option>
							{Object.entries(KIND_LABELS).map(([k, label]) => (
								<option key={k} value={k}>
									{label}
								</option>
							))}
						</select>
					</label>
					<button
						type="submit"
						className="min-h-touch rounded-lg border border-surface-line-strong px-4 text-sm font-semibold">
						Show
					</button>
					<a
						href={`/transactions-csv?${filters}`}
						className="min-h-touch content-center font-semibold text-brand-600 hover:underline">
						Download CSV
					</a>
					{filters.size ? (
						<Link
							href="/finance/transactions"
							className="min-h-touch content-center text-sm text-ink-muted hover:underline">
							Clear filters
						</Link>
					) : null}
				</form>
				{filters.get('shopId') ? (
					<p className="mt-3 text-sm text-ink-muted">Only shop: {shopName ?? 'this shop'}</p>
				) : null}
			</Card>

			<Card>
				{data.items.length === 0 ? (
					<p className="text-sm text-ink-muted">No transactions for these filters.</p>
				) : (
					<div className="overflow-x-auto">
						<table className="min-w-full text-sm">
							<thead className="text-left text-xs uppercase text-ink-muted">
								<tr>
									<th className="py-2 pr-3">When</th>
									<th className="py-2 pr-3">What</th>
									<th className="py-2 pr-3">Shop</th>
									<th className="py-2 pr-3">Order</th>
									<th className="py-2 pr-3">Entries</th>
									<th className="py-2 text-right">QareebGo earned</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-surface-line align-top">
								{data.items.map((tx) => (
									<tr key={tx.id}>
										<td className="whitespace-nowrap py-3 pr-3 text-ink-muted">
											{pkTime.format(new Date(tx.at))}
										</td>
										<td className="py-3 pr-3">
											<p className="font-semibold text-ink-strong">
												{KIND_LABELS[tx.kind] ?? tx.kind}
											</p>
											{tx.byStaff ? (
												<p className="text-xs text-ink-muted">by {tx.byStaff}</p>
											) : null}
											{tx.memo &&
											tx.kind !== 'ORDER_DELIVERED' &&
											tx.kind !== 'SHOP_DELIVERY_COMMISSION' ? (
												<p className="text-xs text-ink-muted">{tx.memo}</p>
											) : null}
										</td>
										<td className="py-3 pr-3">
											{tx.shop ? (
												<Link
													href={withFilters({ shopId: tx.shop.id })}
													className="text-brand-700 hover:underline">
													{tx.shop.name}
												</Link>
											) : (
												'—'
											)}
										</td>
										<td className="py-3 pr-3">
											{tx.order ? (
												<Link
													href={`/orders/${tx.order.id}`}
													className="text-brand-700 hover:underline">
													{tx.order.orderNo}
												</Link>
											) : (
												'—'
											)}
										</td>
										<td className="min-w-64 py-3 pr-3">
											<TransactionLines tx={tx} />
										</td>
										<td
											className={`py-3 text-right font-semibold tabular-nums ${earnedBy(tx) < 0 ? 'text-status-problem-fg' : 'text-ink-strong'}`}>
											{signed(earnedBy(tx))}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
				<div className="mt-4 flex gap-4 text-sm">
					{p.cursor ? (
						<Link href={withFilters({})} className="font-semibold text-brand-700 hover:underline">
							← Newest
						</Link>
					) : null}
					{data.nextCursor ? (
						<Link
							href={withFilters({ cursor: data.nextCursor })}
							className="font-semibold text-brand-700 hover:underline">
							Older →
						</Link>
					) : null}
				</div>
			</Card>
		</div>
	);
}
