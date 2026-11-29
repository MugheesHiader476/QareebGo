/** Support: buyer complaints (M5). Open ones first. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';

export const metadata: Metadata = { title: 'Support' };

type Item = {
	id: string;
	orderNo: string | null;
	shopName: string | null;
	category: string;
	status: string;
	createdAt: string;
};

const TABS = [
	{ key: 'OPEN', label: 'Open' },
	{ key: 'IN_PROGRESS', label: 'In progress' },
	{ key: 'RESOLVED', label: 'Resolved' },
	{ key: 'REJECTED', label: 'Not upheld' },
] as const;

export default async function SupportPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string }>;
}) {
	const session = await requirePermission('tickets.manage');
	const { status } = await searchParams;
	const tab = TABS.find((t) => t.key === status) ?? TABS[0];
	const page = await staffApi<{ items: Item[] }>(
		session,
		`/admin/tickets?${new URLSearchParams({ status: tab.key, limit: '50' })}`,
	);
	return (
		<div className="space-y-6">
			<PageHeader
				title="Support"
				intro="Buyer complaints about delivered orders. The shop refunds the buyer itself; you help both sides and can give the shop a commission credit or the rider a strike."
			/>
			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/support?status=${t.key}` }))}
			/>
			<p className="text-sm">
				<Link href="/support/chat-reports" className="font-semibold text-brand-700 hover:underline">
					Reported chat messages →
				</Link>
			</p>
			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th className="px-4 py-3">Order</th>
							<th className="px-4 py-3">Shop</th>
							<th className="px-4 py-3">Problem</th>
							<th className="px-4 py-3">Status</th>
							<th className="px-4 py-3">Opened</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={5} className="px-4 py-10 text-center text-ink-muted">
									Nothing here.
								</td>
							</tr>
						) : (
							page.items.map((t) => (
								<tr key={t.id} className="hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/support/${t.id}`}
											className="font-semibold text-brand-700 hover:underline">
											{t.orderNo ?? '—'}
										</Link>
									</td>
									<td className="px-4 py-3">{t.shopName ?? '—'}</td>
									<td className="px-4 py-3">{t.category.replaceAll('_', ' ').toLowerCase()}</td>
									<td className="px-4 py-3">
										<StatusBadge status={t.status} />
									</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink-muted">
										{pkTime.format(new Date(t.createdAt))}
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
}
