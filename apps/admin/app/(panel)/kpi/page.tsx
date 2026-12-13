/**
 * Pilot numbers (doc 18 §2.6, D-097): the daily KPIs without SQL, and the shops to watch —
 * missed orders, acceptance, holiday and auto-accept (with the staff switch-off, D-095).
 * Days are Pakistan days of when the order was placed; rebuilt every hour.
 */
import type { KpiCounts, KpiResponse, KpiShopsResponse } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { Card, formatPaisa, PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { AutoAcceptOffForm, RefreshForm } from './forms';

export const metadata: Metadata = { title: 'Pilot numbers' };

const RANGES = [
	{ key: '1', label: 'Today' },
	{ key: '7', label: 'Last 7 days' },
	{ key: '30', label: 'Last 30 days' },
] as const;

/** Basis points → "92.5 %"; null → "—". */
const pct = (bps: number | null) => (bps === null ? '—' : `${(bps / 100).toFixed(1)} %`);
const mins = (m: number | null) => (m === null ? '—' : `${m.toFixed(1)} min`);

/** Targets are the success metrics in doc 01 §8 — a value on the wrong side is shown in red. */
const GOAL = { acceptanceBps: 8500, riderWithin10Bps: 9000, completionBps: 9500, disputeBps: 300 };

function Stat({
	label,
	value,
	hint,
	bad,
}: {
	label: string;
	value: string;
	hint?: string;
	bad?: boolean;
}) {
	return (
		<Card>
			<p className="text-sm text-ink-muted">{label}</p>
			<p
				className={`text-2xl font-bold tabular-nums ${bad ? 'text-status-problem-fg' : 'text-ink-strong'}`}>
				{value}
			</p>
			{hint ? <p className="mt-1 text-xs text-ink-muted">{hint}</p> : null}
		</Card>
	);
}

const below = (bps: number | null, target: number) => bps !== null && bps < target;

function Cards({ t }: { t: KpiCounts }) {
	return (
		<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
			<Stat
				label="Orders placed"
				value={String(t.ordersPlaced)}
				hint={`${t.deliveredCount} delivered`}
			/>
			<Stat label="Delivered value" value={formatPaisa(t.gmvDeliveredPaisa)} />
			<Stat
				label="Shop acceptance"
				value={pct(t.acceptanceRateBps)}
				hint="Goal 85 % or more"
				bad={below(t.acceptanceRateBps, GOAL.acceptanceBps)}
			/>
			<Stat
				label="Missed orders"
				value={String(t.missedCount)}
				hint="Shop did not answer in 5 min"
				bad={t.missedCount > 0}
			/>
			<Stat
				label="Rider found in 10 min"
				value={pct(t.riderWithin10Bps)}
				hint={`${t.riderAssigned} of ${t.riderSearches} searches found a rider · goal 90 %`}
				bad={below(t.riderWithin10Bps, GOAL.riderWithin10Bps)}
			/>
			<Stat label="Average time to rider" value={mins(t.avgMinutesToRider)} />
			<Stat
				label="Completed"
				value={pct(t.completionRateBps)}
				hint="Delivered ÷ placed · goal 95 %"
				bad={below(t.completionRateBps, GOAL.completionBps)}
			/>
			<Stat
				label="Complaints"
				value={pct(t.disputeRateBps)}
				hint={`${t.disputedCount} ${t.disputedCount === 1 ? 'order' : 'orders'} · goal under 3 %`}
				bad={t.disputeRateBps !== null && t.disputeRateBps >= GOAL.disputeBps}
			/>
			<Stat label="Active shops" value={String(t.activeShops)} hint="Got an order" />
			<Stat label="Active riders" value={String(t.activeRiders)} hint="Took a job" />
		</div>
	);
}

export default async function KpiPage({
	searchParams,
}: {
	searchParams: Promise<{ days?: string }>;
}) {
	const session = await requirePermission('orders.manage');
	const params = await searchParams;
	const range = RANGES.find((r) => r.key === params.days) ?? RANGES[1];
	const query = new URLSearchParams({ days: range.key });
	const [kpi, shops] = await Promise.all([
		staffApi<KpiResponse>(session, `/admin/kpi?${query}`),
		staffApi<KpiShopsResponse>(session, `/admin/kpi/shops?${query}`),
	]);

	return (
		<div className="space-y-6">
			<PageHeader
				title="Pilot numbers"
				intro="How the pilot is going, day by day. Days follow Pakistan time and count orders by the day they were placed. The numbers rebuild every hour."
			/>

			<div className="flex flex-wrap items-start justify-between gap-4">
				<Tabs
					active={range.key}
					items={RANGES.map((r) => ({ key: r.key, label: r.label, href: `/kpi?days=${r.key}` }))}
				/>
				<div className="text-right text-sm text-ink-muted">
					<p className="mb-2">
						Last rebuilt: {kpi.updatedAt ? pkTime.format(new Date(kpi.updatedAt)) : 'not yet'}
					</p>
					<RefreshForm />
				</div>
			</div>

			<Cards t={kpi.totals} />

			<Card title="Day by day">
				<div className="overflow-x-auto">
					<table className="min-w-full text-sm">
						<thead className="text-left text-xs uppercase text-ink-muted">
							<tr>
								<th className="py-2 pr-3">Day</th>
								<th className="py-2 pr-3 text-right">Placed</th>
								<th className="py-2 pr-3 text-right">Delivered</th>
								<th className="py-2 pr-3 text-right">Value</th>
								<th className="py-2 pr-3 text-right">Acceptance</th>
								<th className="py-2 pr-3 text-right">Missed</th>
								<th className="py-2 pr-3 text-right">Rider in 10 min</th>
								<th className="py-2 pr-3 text-right">Median to rider</th>
								<th className="py-2 text-right">Complaints</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-surface-line tabular-nums">
							{kpi.days.map((d) => (
								<tr key={d.day}>
									<td className="py-2 pr-3">{d.day}</td>
									<td className="py-2 pr-3 text-right">{d.ordersPlaced}</td>
									<td className="py-2 pr-3 text-right">{d.deliveredCount}</td>
									<td className="py-2 pr-3 text-right">{formatPaisa(d.gmvDeliveredPaisa)}</td>
									<td
										className={`py-2 pr-3 text-right ${below(d.acceptanceRateBps, GOAL.acceptanceBps) ? 'font-semibold text-status-problem-fg' : ''}`}>
										{pct(d.acceptanceRateBps)}
									</td>
									<td className="py-2 pr-3 text-right">{d.missedCount}</td>
									<td className="py-2 pr-3 text-right">{pct(d.riderWithin10Bps)}</td>
									<td className="py-2 pr-3 text-right">{mins(d.medianMinutesToRider)}</td>
									<td className="py-2 text-right">{d.disputedCount}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</Card>

			<Card title="Shops to watch">
				<p className="mb-3 text-sm text-ink-muted">
					Shops with orders in this range, or with auto-accept on. Most missed orders first. A shop
					with auto-accept on confirms orders by itself; turn it off here if it is not keeping them.
				</p>
				{shops.items.length === 0 ? (
					<p className="text-sm text-ink-muted">No shop had orders in this range.</p>
				) : (
					<div className="overflow-x-auto">
						<table className="min-w-full text-sm">
							<thead className="text-left text-xs uppercase text-ink-muted">
								<tr>
									<th className="py-2 pr-3">Shop</th>
									<th className="py-2 pr-3 text-right">Placed</th>
									<th className="py-2 pr-3 text-right">Kept</th>
									<th className="py-2 pr-3 text-right">Dropped</th>
									<th className="py-2 pr-3 text-right">Missed</th>
									<th className="py-2 pr-3 text-right">Acceptance</th>
									<th className="py-2 pr-3">Holiday</th>
									<th className="py-2">Auto-accept</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-surface-line tabular-nums">
								{shops.items.map((s) => (
									<tr key={s.shopId} className="align-top">
										<td className="py-2 pr-3">
											<p className="font-semibold text-ink-strong">{s.name}</p>
											<div className="mt-1 flex flex-wrap gap-1">
												<StatusBadge status={s.status} />
												{!s.isOpen ? <StatusBadge status="PAUSED" tone="pending" /> : null}
											</div>
										</td>
										<td className="py-2 pr-3 text-right">{s.ordersPlaced}</td>
										<td className="py-2 pr-3 text-right">{s.keptCount}</td>
										<td className="py-2 pr-3 text-right">{s.droppedCount}</td>
										<td
											className={`py-2 pr-3 text-right ${s.missedCount > 0 ? 'font-semibold text-status-problem-fg' : ''}`}>
											{s.missedCount}
										</td>
										<td className="py-2 pr-3 text-right">{pct(s.acceptanceRateBps)}</td>
										<td className="py-2 pr-3">
											{s.holiday ? (
												<span title={s.holiday.note ?? undefined}>
													{s.holiday.from} → {s.holiday.to}
												</span>
											) : (
												'—'
											)}
										</td>
										<td className="py-2">
											{s.autoAccept ? (
												<div className="space-y-2">
													<StatusBadge status="ON" tone="done" />
													<AutoAcceptOffForm shopId={s.shopId} />
												</div>
											) : (
												<span className="text-ink-muted">Off · {s.deliveredEver} delivered</span>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</Card>
		</div>
	);
}
