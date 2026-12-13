/**
 * Finance (M5; D-074): weekly shop bills and payments to confirm, the period report (+ CSV), and
 * the nightly money checks. Buyers pay shops directly; QareebGo only bills its commission.
 */
import type { FinanceReport, ReconciliationView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
	Card,
	formatPaisa,
	inputClass,
	PageHeader,
	pkTime,
	StatusBadge,
	Tabs,
} from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { GenerateBillsForm, RunChecksForm } from './forms';

export const metadata: Metadata = { title: 'Finance' };

type BillItem = {
	id: string;
	shopName: string;
	districtName: string;
	periodStart: string;
	periodEnd: string;
	amountPaisa: number;
	status: string;
	dueDate: string;
	overdue: boolean;
	payment: { method: string; referenceNo: string } | null;
	shopBalancePaisa: number;
};

const TABS = [
	{ key: 'check', label: 'To check', query: { status: 'PAYMENT_SUBMITTED' } },
	{ key: 'open', label: 'Unpaid', query: { status: 'ISSUED' } },
	{ key: 'overdue', label: 'Overdue', query: { overdue: 'true' } },
	{ key: 'paid', label: 'Paid', query: { status: 'PAID' } },
	{ key: 'all', label: 'All', query: {} },
] as const;

const pkDate = (d: Date) => new Date(d.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
/** Default report range: the last 7 days in Pakistan time. */
function lastSevenDays(): { from: string; to: string } {
	const now = new Date();
	return { from: pkDate(new Date(now.getTime() - 6 * 86_400_000)), to: pkDate(now) };
}

export default async function FinancePage({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; from?: string; to?: string }>;
}) {
	const session = await requirePermission('finance.deposits');
	const params = await searchParams;
	const tab = TABS.find((t) => t.key === params.tab) ?? TABS[0];
	const range = lastSevenDays();
	const from = /^\d{4}-\d{2}-\d{2}$/.test(params.from ?? '') ? (params.from as string) : range.from;
	const to = /^\d{4}-\d{2}-\d{2}$/.test(params.to ?? '') ? (params.to as string) : range.to;
	const [bills, report, checks] = await Promise.all([
		staffApi<{ items: BillItem[] }>(
			session,
			`/admin/bills?${new URLSearchParams({ limit: '50', ...tab.query })}`,
		),
		staffApi<FinanceReport>(session, `/admin/finance/report?${new URLSearchParams({ from, to })}`),
		staffApi<ReconciliationView | null>(session, '/admin/finance/reconciliation'),
	]);
	const canGenerate = session.admin.permissions.includes('settings.manage');

	return (
		<div className="space-y-6">
			<PageHeader
				title="Finance"
				intro="Buyers pay shops directly. Every Monday each shop gets a bill for QareebGo’s commission and delivery share; shops pay by Easypaisa/JazzCash and you confirm here."
			/>

			<div className="grid gap-4 sm:grid-cols-4">
				{[
					['Commission', report.commissionPaisa],
					['Delivery share', report.deliveryCutPaisa],
					['Collected', report.collectedPaisa],
					['Unpaid now (all shops)', report.outstandingPaisa],
				].map(([label, value]) => (
					<Card key={String(label)}>
						<p className="text-sm text-ink-muted">{label}</p>
						<p className="text-2xl font-bold text-ink-strong">{formatPaisa(Number(value))}</p>
					</Card>
				))}
			</div>

			<Card title="Report">
				<form className="flex flex-wrap items-end gap-3" action="/finance">
					<input type="hidden" name="tab" value={tab.key} />
					<label className="text-sm">
						<span className="text-ink-muted">From</span>
						<input type="date" name="from" defaultValue={from} className={inputClass} />
					</label>
					<label className="text-sm">
						<span className="text-ink-muted">To</span>
						<input type="date" name="to" defaultValue={to} className={inputClass} />
					</label>
					<button
						type="submit"
						className="min-h-touch rounded-lg border border-surface-line-strong px-4 text-sm font-semibold">
						Show
					</button>
					<a
						href={`/finance-csv?${new URLSearchParams({ from, to })}`}
						className="min-h-touch content-center font-semibold text-brand-600 hover:underline">
						Download CSV
					</a>
					<Link
						href={`/finance/transactions?${new URLSearchParams({ from, to })}`}
						className="min-h-touch content-center font-semibold text-brand-600 hover:underline">
						All transactions
					</Link>
				</form>
				<p className="mt-3 text-sm text-ink-muted">
					{report.ordersDelivered} orders delivered · item sales{' '}
					{formatPaisa(report.itemsSalesPaisa)} · credits {formatPaisa(report.creditsPaisa)}
				</p>
				<table className="mt-3 min-w-full text-sm">
					<thead className="text-left text-xs uppercase text-ink-muted">
						<tr>
							<th className="py-2">Shop</th>
							<th className="py-2 text-right">Orders</th>
							<th className="py-2 text-right">Commission</th>
							<th className="py-2 text-right">Delivery share</th>
							<th className="py-2 text-right">Owes now</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{report.byShop.map((s) => (
							<tr key={s.shopId}>
								<td className="py-2">{s.shopName}</td>
								<td className="py-2 text-right">{s.orders}</td>
								<td className="py-2 text-right">{formatPaisa(s.commissionPaisa)}</td>
								<td className="py-2 text-right">{formatPaisa(s.deliveryCutPaisa)}</td>
								<td className="py-2 text-right font-semibold">
									{formatPaisa(Math.max(0, s.balancePaisa))}
								</td>
							</tr>
						))}
					</tbody>
				</table>
				{report.riderCash.length ? (
					<>
						<h3 className="mt-5 font-semibold text-ink-strong">
							Cash riders still hold (to return to shops)
						</h3>
						<ul className="mt-2 space-y-1 text-sm">
							{report.riderCash.map((r) => (
								<li key={r.riderId}>
									{r.riderName ?? '—'} · {formatPaisa(r.cashInHandPaisa)}
									{r.oldestSince ? ` · since ${pkTime.format(new Date(r.oldestSince))}` : ''}
								</li>
							))}
						</ul>
					</>
				) : null}
			</Card>

			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({
					key: t.key,
					label: t.label,
					href: `/finance?${new URLSearchParams({ tab: t.key, from, to })}`,
				}))}
			/>
			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th className="px-4 py-3">Shop</th>
							<th className="px-4 py-3">Week</th>
							<th className="px-4 py-3 text-right">Bill</th>
							<th className="px-4 py-3">Status</th>
							<th className="px-4 py-3">Payment ref.</th>
							<th className="px-4 py-3 text-right">Owes now</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{bills.items.length === 0 ? (
							<tr>
								<td colSpan={6} className="px-4 py-10 text-center text-ink-muted">
									Nothing here.
								</td>
							</tr>
						) : (
							bills.items.map((b) => (
								<tr key={b.id} className="hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/finance/bills/${b.id}`}
											className="font-semibold text-brand-700 hover:underline">
											{b.shopName}
										</Link>
										<span className="block text-xs text-ink-muted">{b.districtName}</span>
									</td>
									<td className="whitespace-nowrap px-4 py-3">{`${b.periodStart} – ${b.periodEnd}`}</td>
									<td className="px-4 py-3 text-right">{formatPaisa(b.amountPaisa)}</td>
									<td className="px-4 py-3">
										<StatusBadge
											status={b.overdue ? 'OVERDUE' : b.status}
											tone={b.overdue ? 'problem' : undefined}
										/>
									</td>
									<td className="px-4 py-3">
										{b.payment
											? `${b.payment.method.toLowerCase()} · ${b.payment.referenceNo}`
											: '—'}
									</td>
									<td className="px-4 py-3 text-right">
										{formatPaisa(Math.max(0, b.shopBalancePaisa))}
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>

			<Card title="Money checks">
				{checks ? (
					<>
						<p className="mb-2 text-sm">
							<StatusBadge
								status={checks.ok ? 'OK' : 'PROBLEM'}
								tone={checks.ok ? 'done' : 'problem'}
							/>{' '}
							last run {pkTime.format(new Date(checks.startedAt))}
						</p>
						<ul className="space-y-1 text-sm">
							{checks.checks.map((c) => (
								<li key={c.name}>
									<span className={c.ok ? 'text-status-done-fg' : 'text-status-problem-fg'}>
										{c.ok ? '✓' : '✗'}
									</span>{' '}
									{c.name}
									<span className="block text-xs text-ink-muted">{c.detail}</span>
								</li>
							))}
						</ul>
					</>
				) : (
					<p className="text-sm text-ink-muted">Not run yet (runs every night at 2 am).</p>
				)}
				<div className="mt-4 flex flex-wrap gap-4">
					<RunChecksForm />
					{canGenerate ? <GenerateBillsForm /> : null}
				</div>
			</Card>
		</div>
	);
}
