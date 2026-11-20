import type { VerificationQueueItem } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, pkTime, StatusBadge, Tabs } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';

export const metadata: Metadata = { title: 'Verification' };

const TABS = [
	{ key: 'open', label: 'Waiting & in review', status: undefined },
	{ key: 'NEEDS_INFO', label: 'Needs info', status: 'NEEDS_INFO' },
	{ key: 'APPROVED', label: 'Approved', status: 'APPROVED' },
	{ key: 'REJECTED', label: 'Rejected', status: 'REJECTED' },
] as const;

function waiting(minutes: number | null) {
	if (minutes === null) return '—';
	if (minutes < 60) return `${minutes} min`;
	if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
	return `${Math.floor(minutes / 1440)} days`;
}

export default async function VerificationQueuePage({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; cursor?: string; subject?: string }>;
}) {
	const session = await requirePermission('kyc.review');
	const params = await searchParams;
	const subject = params.subject === 'RIDER' ? 'RIDER' : 'SHOP';
	const tab = TABS.find((t) => t.key === params.tab) ?? TABS[0];
	const query = new URLSearchParams({ limit: '25', subject });
	if (tab.status) query.set('status', tab.status);
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 64));
	const page = await staffApi<{ items: VerificationQueueItem[]; nextCursor: string | null }>(
		session,
		`/admin/verifications?${query}`,
	);

	return (
		<div className="space-y-6">
			<PageHeader
				title={subject === 'RIDER' ? 'Rider verification' : 'Shop verification'}
				intro={
					subject === 'RIDER'
						? 'New riders wait here until you check their CNIC, selfie, driving licence and vehicle papers, and call their emergency contact. Oldest first. Press “Claim” before you start.'
						: 'New shops wait here until a reviewer checks their CNIC, selfie and shop photo. Oldest first. Open one and press “Claim” so no one else works on it at the same time.'
				}
			/>
			<Tabs
				active={subject}
				items={[
					{ key: 'SHOP', label: 'Shops', href: `/verification?subject=SHOP&tab=${tab.key}` },
					{ key: 'RIDER', label: 'Riders', href: `/verification?subject=RIDER&tab=${tab.key}` },
				]}
			/>
			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({
					key: t.key,
					label: t.label,
					href: `/verification?subject=${subject}&tab=${t.key}`,
				}))}
			/>

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								{subject === 'RIDER' ? 'Rider' : 'Shop'}
							</th>
							<th scope="col" className="px-4 py-3">
								District
							</th>
							<th scope="col" className="px-4 py-3">
								Status
							</th>
							<th scope="col" className="px-4 py-3">
								Submitted
							</th>
							<th scope="col" className="px-4 py-3">
								Waiting
							</th>
							<th scope="col" className="px-4 py-3">
								Reviewer
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={6} className="px-4 py-10 text-center text-ink-muted">
									Nothing here right now.
								</td>
							</tr>
						) : (
							page.items.map((item) => (
								<tr key={item.id} className="hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/verification/${item.id}`}
											className="font-semibold text-brand-700 hover:underline">
											{item.subjectName}
										</Link>
										{item.attempt > 1 ? (
											<span className="ml-2 text-xs text-ink-muted">attempt {item.attempt}</span>
										) : null}
									</td>
									<td className="px-4 py-3 text-ink">{item.districtName}</td>
									<td className="px-4 py-3">
										<StatusBadge status={item.status} />
									</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink">
										{item.submittedAt ? pkTime.format(new Date(item.submittedAt)) : '—'}
									</td>
									<td
										className={`whitespace-nowrap px-4 py-3 font-semibold ${
											(item.waitingMinutes ?? 0) > 24 * 60 ? 'text-status-problem-fg' : 'text-ink'
										}`}>
										{['SUBMITTED', 'UNDER_REVIEW'].includes(item.status)
											? waiting(item.waitingMinutes)
											: '—'}
									</td>
									<td className="px-4 py-3 text-ink-muted">{item.reviewer?.email ?? '—'}</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>
			{page.nextCursor ? (
				<div className="text-right">
					<Link
						href={`/verification?${new URLSearchParams({ subject, tab: tab.key, cursor: page.nextCursor })}`}
						className="font-semibold text-brand-600 hover:underline">
						More →
					</Link>
				</div>
			) : null}
		</div>
	);
}
