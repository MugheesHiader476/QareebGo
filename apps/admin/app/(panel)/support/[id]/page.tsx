/** One complaint: messages between buyer, shop and QareebGo; reply or close it. */
import type { AdminOrderDetail, TicketView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { TicketForms } from '../../finance/forms';

export const metadata: Metadata = { title: 'Complaint' };

const FROM: Record<string, string> = { BUYER: 'Buyer', SHOP: 'Shop', QAREEBGO: 'QareebGo' };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
	const session = await requirePermission('tickets.manage');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let t: TicketView;
	try {
		t = await staffApi<TicketView>(session, `/admin/tickets/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const order =
		t.orderId && session.admin.permissions.includes('orders.view')
			? await staffApi<AdminOrderDetail>(session, `/admin/orders/${t.orderId}`).catch(() => null)
			: null;

	return (
		<div className="space-y-6">
			<PageHeader
				title={`Complaint · ${t.orderNo ?? ''}`}
				back={{ href: '/support', label: 'Support' }}
				intro={
					<>
						<StatusBadge status={t.status} /> · {t.category.replaceAll('_', ' ').toLowerCase()} ·{' '}
						{t.shopName ?? ''} · opened {pkTime.format(new Date(t.createdAt))}
					</>
				}
			/>
			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Messages">
						<ol className="space-y-3">
							{t.messages.map((m, i) => (
								<li
									key={`${m.at}-${i}`}
									className="rounded-lg border border-surface-line p-3 text-sm">
									<p className="text-xs font-semibold text-ink-muted">
										{FROM[m.from] ?? m.from} · {pkTime.format(new Date(m.at))}
										{m.hasPhoto ? (
											<>
												{' · '}
												<a
													href={`/ticket-photo/${t.id}/${m.id}`}
													target="_blank"
													rel="noreferrer"
													className="text-brand-600 hover:underline">
													open photo
												</a>
											</>
										) : null}
									</p>
									<p className="mt-1 whitespace-pre-wrap text-ink-strong">{m.body}</p>
								</li>
							))}
						</ol>
						{t.resolution ? (
							<p className="mt-4 text-sm font-semibold">Decision: {t.resolution}</p>
						) : null}
					</Card>
					{order ? (
						<Card title="Order">
							<p className="text-sm">
								<Link
									href={`/orders/${order.id}`}
									className="font-semibold text-brand-700 hover:underline">
									{order.orderNo}
								</Link>{' '}
								· {order.items.length} item(s) ·{' '}
								{order.delivery?.rider?.name
									? `rider ${order.delivery.rider.name}`
									: 'shop delivered'}
							</p>
						</Card>
					) : null}
				</div>
				<div className="space-y-6">
					{t.canReply ? (
						<Card title="Act">
							<TicketForms ticketId={t.id} hasRider={Boolean(order?.delivery?.rider)} />
						</Card>
					) : (
						<Card>
							<p className="text-sm text-ink-muted">This complaint is closed.</p>
						</Card>
					)}
				</div>
			</div>
		</div>
	);
}
