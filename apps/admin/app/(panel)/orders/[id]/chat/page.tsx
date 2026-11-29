/**
 * An order's buyer ↔ shop chat for support staff (D-085). Opening this page is written to the
 * audit log (chats are private) — so it is its own page, not part of the auto-refreshing order.
 */
import type { AdminChatView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
	Card,
	dangerButtonClass,
	Notice,
	PageHeader,
	pkTime,
	secondaryButtonClass,
} from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { setChatLockAction } from '../../../support/chat-reports/actions';

export const metadata: Metadata = { title: 'Order chat' };

export default async function OrderChatPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('tickets.manage');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let c: AdminChatView;
	try {
		c = await staffApi<AdminChatView>(session, `/admin/orders/${id}/messages`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	return (
		<div className="space-y-6">
			<PageHeader
				title={`Chat · ${c.orderNo}`}
				back={{ href: `/orders/${c.orderId}`, label: 'Order' }}
				intro={`${c.shopName} ↔ ${c.buyerName}. This view is recorded in the audit log.`}
			/>
			{c.locked ? (
				<Notice tone="pending">This chat is locked: both sides can read it but not write.</Notice>
			) : null}
			<Card title={`${c.items.length} messages`}>
				{c.items.length === 0 ? (
					<p className="text-sm text-ink-muted">No messages yet.</p>
				) : (
					<ul className="space-y-3">
						{c.items.map((m) => (
							<li
								key={m.id}
								className={`flex ${m.from === 'SHOP' ? 'justify-end' : 'justify-start'}`}>
								<div
									className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm ${
										m.from === 'SHOP'
											? 'bg-brand-600 text-white'
											: 'bg-surface-soft text-ink-strong ring-1 ring-surface-line'
									} ${m.reports ? 'ring-2 ring-status-problem-fg' : ''}`}>
									<div className="text-xs font-semibold opacity-80">
										{m.from === 'SHOP' ? c.shopName : c.buyerName}
									</div>
									{m.photoUrl ? (
										// eslint-disable-next-line @next/next/no-img-element -- short-lived private link
										<img
											src={m.photoUrl}
											alt="Photo in chat"
											className="mt-1 max-h-64 rounded-lg"
										/>
									) : null}
									{m.message ? <p className="whitespace-pre-wrap">{m.message}</p> : null}
									<div className="mt-1 text-[11px] opacity-75">
										{pkTime.format(new Date(m.at))}
										{m.reports ? ` · reported ×${m.reports}` : ''}
									</div>
								</div>
							</li>
						))}
					</ul>
				)}
			</Card>
			<form action={setChatLockAction}>
				<input type="hidden" name="orderId" value={c.orderId} />
				<input type="hidden" name="locked" value={c.locked ? 'false' : 'true'} />
				<button type="submit" className={c.locked ? secondaryButtonClass : dangerButtonClass}>
					{c.locked ? 'Unlock chat' : 'Lock chat (read-only for both sides)'}
				</button>
			</form>
		</div>
	);
}
