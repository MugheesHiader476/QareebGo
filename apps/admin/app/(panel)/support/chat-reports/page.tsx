/** Support → Chat reports (D-085): messages a buyer or shop reported; dismiss or lock the chat. */
import type { AdminChatReport } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
	dangerButtonClass,
	PageHeader,
	pkTime,
	secondaryButtonClass,
	StatusBadge,
	Tabs,
} from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { resolveChatReportAction } from './actions';

export const metadata: Metadata = { title: 'Chat reports' };

const TABS = [
	{ key: 'OPEN', label: 'Open' },
	{ key: 'DISMISSED', label: 'Dismissed' },
	{ key: 'CHAT_LOCKED', label: 'Chat locked' },
] as const;

const REASON: Record<AdminChatReport['reason'], string> = {
	ABUSE: 'Abusive or rude',
	SPAM: 'Spam',
	SCAM: 'Scam / extra money',
	OTHER: 'Other',
};

export default async function ChatReportsPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string }>;
}) {
	const session = await requirePermission('tickets.manage');
	const { status } = await searchParams;
	const tab = TABS.find((t) => t.key === status) ?? TABS[0];
	const page = await staffApi<{ items: AdminChatReport[] }>(
		session,
		`/admin/chat-reports?${new URLSearchParams({ status: tab.key })}`,
	);
	return (
		<div className="space-y-6">
			<PageHeader
				title="Chat reports"
				back={{ href: '/support', label: 'Support' }}
				intro="Messages a buyer or a shop reported in an order chat. Read the whole chat before deciding. Locking makes that order's chat read-only for both sides."
			/>
			<Tabs
				active={tab.key}
				items={TABS.map((t) => ({
					key: t.key,
					label: t.label,
					href: `/support/chat-reports?status=${t.key}`,
				}))}
			/>
			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th className="px-4 py-3">Order</th>
							<th className="px-4 py-3">Message</th>
							<th className="px-4 py-3">Reason</th>
							<th className="px-4 py-3">Reported</th>
							<th className="px-4 py-3">{tab.key === 'OPEN' ? 'Decide' : 'Status'}</th>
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
							page.items.map((r) => (
								<tr key={r.id} className="align-top hover:bg-surface-soft">
									<td className="px-4 py-3">
										<Link
											href={`/orders/${r.orderId}/chat`}
											className="font-semibold text-brand-700 hover:underline">
											{r.orderNo}
										</Link>
										<div className="text-xs text-ink-muted">read the chat →</div>
									</td>
									<td className="max-w-md px-4 py-3">
										<div className="text-xs font-semibold text-ink-muted">
											{r.from === 'SHOP' ? 'Shop wrote' : 'Buyer wrote'}
										</div>
										<div className="whitespace-pre-wrap">{r.message || '(photo)'}</div>
									</td>
									<td className="px-4 py-3">
										{REASON[r.reason]}
										<div className="text-xs text-ink-muted">
											by the {r.reporterSide === 'SHOP' ? 'shop' : 'buyer'}
										</div>
										{r.note ? <div className="mt-1 text-xs">“{r.note}”</div> : null}
									</td>
									<td className="whitespace-nowrap px-4 py-3 text-ink-muted">
										{pkTime.format(new Date(r.at))}
									</td>
									<td className="px-4 py-3">
										{r.status === 'OPEN' ? (
											<div className="flex flex-wrap gap-2">
												<form action={resolveChatReportAction}>
													<input type="hidden" name="id" value={r.id} />
													<input type="hidden" name="action" value="DISMISS" />
													<button type="submit" className={secondaryButtonClass}>
														Dismiss
													</button>
												</form>
												<form action={resolveChatReportAction}>
													<input type="hidden" name="id" value={r.id} />
													<input type="hidden" name="action" value="LOCK_CHAT" />
													<button type="submit" className={dangerButtonClass}>
														Lock chat
													</button>
												</form>
											</div>
										) : (
											<StatusBadge status={r.status} />
										)}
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
