/**
 * Riders & delivery (task 4.8; docs/plan/11 Riders): live map of online riders and the riders
 * list (online / on a job / waiting for approval / suspended). Refreshes every 20 seconds.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh } from '@/components/auto-refresh';
import { OsmMap } from '@/components/osm-map';
import { Card, formatPaisa, PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';

export const metadata: Metadata = { title: 'Riders & delivery' };

type RiderItem = {
	id: string;
	name: string | null;
	phoneMasked: string;
	districtName: string;
	vehicleClass: string;
	vehicleNumber: string | null;
	status: string;
	availability: string;
	trustTier: string;
	completedCount: number;
	ratingAvg: number;
	cashInHandPaisa: number;
	lastLocation: { lat: number; lng: number; at: string } | null;
};
type MapItem = {
	riderId: string;
	name: string | null;
	availability: string;
	vehicleClass: string;
	lat: number;
	lng: number;
	at: string;
};

const TABS = [
	{ key: 'online', label: 'Online', query: { availability: 'ONLINE' } },
	{ key: 'job', label: 'On a job', query: { availability: 'ON_JOB' } },
	{ key: 'all', label: 'All riders', query: {} },
	{ key: 'pending', label: 'Waiting for approval', query: { status: 'PENDING_VERIFICATION' } },
	{ key: 'suspended', label: 'Suspended', query: { status: 'SUSPENDED' } },
] as const;

export default async function DeliveriesPage({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; cursor?: string }>;
}) {
	const session = await requirePermission('orders.view');
	const params = await searchParams;
	const tab = TABS.find((t) => t.key === params.tab) ?? TABS[2];
	const query = new URLSearchParams({ limit: '50', ...tab.query });
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const [page, map] = await Promise.all([
		staffApi<{ items: RiderItem[]; nextCursor: string | null }>(session, `/admin/riders?${query}`),
		staffApi<{ items: MapItem[] }>(session, '/admin/riders/map'),
	]);
	const canPrice = session.admin.permissions.includes('settings.manage');

	return (
		<div className="space-y-6">
			<AutoRefresh seconds={20} />
			<PageHeader
				title="Riders & delivery"
				intro="Riders online now, their jobs and limits. New rider applications are reviewed under Verification → Riders."
			/>
			<div className="flex flex-wrap gap-3 text-sm">
				<Link
					href="/verification?subject=RIDER"
					className="font-semibold text-brand-600 hover:underline">
					Rider applications →
				</Link>
				<Link href="/deliveries/pricing" className="font-semibold text-brand-600 hover:underline">
					Delivery prices {canPrice ? '' : '(view)'} →
				</Link>
			</div>

			<Card title={`Live map — ${map.items.length} rider(s) online`}>
				<OsmMap
					markers={map.items.map((r) => ({
						lat: r.lat,
						lng: r.lng,
						color: r.availability === 'ON_JOB' ? '#f97316' : '#16a34a',
						label: `${r.name ?? '—'} · ${r.vehicleClass.toLowerCase()} · ${r.availability === 'ON_JOB' ? 'on a job' : 'free'}`,
					}))}
				/>
				<p className="mt-2 text-xs text-ink-muted">
					Green = free · orange = on a job. Positions older than 10 minutes are hidden.
				</p>
			</Card>

			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/deliveries?tab=${t.key}` }))}
			/>
			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th className="px-4 py-3">Rider</th>
							<th className="px-4 py-3">Vehicle</th>
							<th className="px-4 py-3">Status</th>
							<th className="px-4 py-3">Level</th>
							<th className="px-4 py-3 text-right">Jobs</th>
							<th className="px-4 py-3 text-right">Cash held</th>
							<th className="px-4 py-3">Last seen</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={7} className="px-4 py-10 text-center text-ink-muted">
									No riders here.
								</td>
							</tr>
						) : (
							page.items.map((r) => (
								<tr key={r.id} className="hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/deliveries/riders/${r.id}`}
											className="font-semibold text-brand-700 hover:underline">
											{r.name ?? '—'}
										</Link>
										<span className="block text-xs text-ink-muted">
											{r.phoneMasked} · {r.districtName}
										</span>
									</td>
									<td className="px-4 py-3">
										{r.vehicleClass.toLowerCase()} {r.vehicleNumber ? `· ${r.vehicleNumber}` : ''}
									</td>
									<td className="px-4 py-3">
										<StatusBadge status={r.status} />{' '}
										<span className="text-xs text-ink-muted">
											{r.availability.toLowerCase().replace('_', ' ')}
										</span>
									</td>
									<td className="px-4 py-3">{r.trustTier.toLowerCase()}</td>
									<td className="px-4 py-3 text-right">{r.completedCount}</td>
									<td className="px-4 py-3 text-right">{formatPaisa(r.cashInHandPaisa)}</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink-muted">
										{r.lastLocation ? pkTime.format(new Date(r.lastLocation.at)) : '—'}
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
						href={`/deliveries?${new URLSearchParams({ tab: tab.key, cursor: page.nextCursor })}`}
						className="font-semibold text-brand-600 hover:underline">
						More →
					</Link>
				</div>
			) : null}
		</div>
	);
}
