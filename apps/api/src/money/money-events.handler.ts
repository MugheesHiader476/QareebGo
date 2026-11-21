/** Bills and complaints → notifications (worker). Safe to run twice (deduped per event). */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { formatPKR, type NotificationKey } from '@qareebgo/shared';
import { EventBus } from '../events/event-bus.js';
import type { PublishedEvent } from '../events/outbox.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class MoneyEventsHandler implements OnModuleInit {
	constructor(
		private readonly bus: EventBus,
		private readonly prisma: PrismaService,
		private readonly notifications: NotificationsService,
	) {}

	onModuleInit(): void {
		this.bus.on('bill.issued', (e) => this.toShopOwner(e, 'billIssued'));
		this.bus.on('bill.paid', (e) => this.toShopOwner(e, 'billPaid'));
		this.bus.on('bill.payment_rejected', (e) => this.toShopOwner(e, 'billPaymentRejected'));
		this.bus.on('ticket.opened', (e) => this.onTicket(e));
		this.bus.on('ticket.message', (e) => this.onTicket(e));
		this.bus.on('ticket.resolved', (e) => this.onTicket(e));
	}

	private async toShopOwner(event: PublishedEvent, key: NotificationKey) {
		const p = event.payload as { shopId: string; amountPaisa?: number; dueDate?: string };
		const shop = await this.prisma.shop.findUnique({
			where: { id: p.shopId },
			select: { ownerUserId: true },
		});
		if (!shop) return;
		await this.notifications.notify(
			shop.ownerUserId,
			key,
			{ amount: formatPKR(p.amountPaisa ?? 0), due: p.dueDate ?? '' },
			{ eventId: event.eventId, push: 'updates', data: { screen: 'shop-money' } },
		);
	}

	private async onTicket(event: PublishedEvent) {
		const p = event.payload as {
			ticketId: string;
			orderNo: string;
			shopUserId?: string | null;
			buyerUserId?: string;
			toUserId?: string | null;
		};
		const opts = {
			eventId: event.eventId,
			push: 'updates' as const,
			data: { ticketId: p.ticketId },
		};
		// The shop opens the complaint in shop view (`as: shop`).
		const shopOpts = { ...opts, data: { ticketId: p.ticketId, as: 'shop' } };
		const values = { orderNo: p.orderNo };
		if (event.eventType === 'ticket.opened' && p.shopUserId)
			await this.notifications.notify(p.shopUserId, 'complaintShop', values, shopOpts);
		if (event.eventType === 'ticket.message' && p.toUserId)
			await this.notifications.notify(
				p.toUserId,
				'complaintMessage',
				values,
				p.toUserId === p.shopUserId || (event.payload as { from?: string }).from === 'BUYER'
					? shopOpts
					: opts,
			);
		if (event.eventType === 'ticket.resolved') {
			if (p.buyerUserId)
				await this.notifications.notify(p.buyerUserId, 'complaintClosed', values, opts);
			if (p.shopUserId)
				await this.notifications.notify(p.shopUserId, 'complaintClosed', values, shopOpts);
		}
	}
}
