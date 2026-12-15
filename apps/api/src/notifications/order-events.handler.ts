/**
 * Event → notification matrix (docs/plan/12 §2) and live order hints (06 §3). Runs in the worker
 * on events relayed from the outbox. Every handler is safe to run twice (NotificationsService
 * dedupes per event + person + template; live hints are harmless).
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { formatPKR, type NotificationKey, ORDER_END_TEXTS, orderEndKey } from '@qareebgo/shared';
import { EventBus } from '../events/event-bus.js';
import type { PublishedEvent } from '../events/outbox.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { NotificationsService } from './notifications.service.js';

type OrderPayload = {
	orderId: string;
	orderNo: string;
	shopId: string;
	buyerUserId: string;
	status: string;
	actor: string;
	reason: string | null;
	totalPaisa: number;
	itemsCount?: number;
	/** Accepted for the shop at once (D-095): ring once, no answer reminders. */
	autoAccepted?: boolean;
};

const ORDER_EVENTS = [
	'order.placed',
	'order.reminder',
	'order.confirmed',
	'order.rejected',
	'order.cancelled',
	'order.ready',
	'order.out_for_delivery',
	'order.delivered',
	'order.delivery_failed',
	'order.returned',
	'order.completed',
];

@Injectable()
export class OrderEventsHandler implements OnModuleInit {
	constructor(
		private readonly bus: EventBus,
		private readonly prisma: PrismaService,
		private readonly notifications: NotificationsService,
		private readonly orders: OrdersService,
		private readonly realtime: RealtimeService,
	) {}

	onModuleInit(): void {
		for (const type of ORDER_EVENTS) this.bus.on(type, (e) => this.onOrderEvent(e));
		// Account security (D-089): tell every phone of the account at once.
		this.bus.on('user.reset_code_issued', (e) => this.onSecurity(e, 'securityResetCodeIssued'));
		this.bus.on('user.password_changed', (e) => this.onSecurity(e, 'securityPasswordChanged'));
		this.bus.on('shop.auto_accept.stopped', (e) => this.onAutoAcceptStopped(e));
		// Staff paused / restored the shop, or it followed the owner's account (D-113).
		this.bus.on('shop.suspended', (e) => this.onShopStatus(e, 'shopSuspended'));
		this.bus.on('shop.restored', (e) => this.onShopStatus(e, 'shopRestored'));
		this.bus.on('product.low_stock', (e) => this.onLowStock(e));
		this.bus.on('shop.verification.approved', (e) =>
			this.onVerification(e, 'verificationApproved'),
		);
		this.bus.on('shop.verification.rejected', (e) =>
			this.onVerification(e, 'verificationRejected'),
		);
		this.bus.on('shop.verification.needs_info', (e) =>
			this.onVerification(e, 'verificationNeedsInfo'),
		);
	}

	private async onOrderEvent(event: PublishedEvent) {
		const p = event.payload as OrderPayload;
		const shop = await this.prisma.shop.findUnique({
			where: { id: p.shopId },
			select: { name: true, ownerUserId: true },
		});
		if (!shop) return;

		// Live hints first: buyer, shop and the staff board refetch.
		const hint = { orderId: p.orderId, status: p.status, at: event.occurredAt };
		this.realtime.emit(
			[rooms.user(p.buyerUserId), rooms.shop(p.shopId), rooms.adminOrders],
			'order.updated',
			hint,
		);

		const base = { orderNo: p.orderNo, shop: shop.name, total: formatPKR(p.totalPaisa) };
		const data = { orderId: p.orderId, orderNo: p.orderNo };
		const opts = { eventId: event.eventId, data };
		const toBuyer = (
			key: NotificationKey,
			extra: Parameters<NotificationsService['notify']>[3] = opts,
			values = {},
		) => this.notifications.notify(p.buyerUserId, key, { ...base, ...values }, extra);
		const toShop = (
			key: NotificationKey,
			extra: Parameters<NotificationsService['notify']>[3] = opts,
		) => this.notifications.notify(shop.ownerUserId, key, base, extra);

		// The same reason sentence the order screen shows (D-101), in both languages.
		const why = () => {
			const key = orderEndKey(p.status, p.actor, p.reason);
			return { why: key ? ORDER_END_TEXTS[key] : { ur: '', en: '' } };
		};
		switch (event.eventType) {
			case 'order.placed':
				this.realtime.emit([rooms.shop(p.shopId)], 'order.new', {
					orderId: p.orderId,
					orderNo: p.orderNo,
					total: p.totalPaisa,
					itemsCount: p.itemsCount ?? 0,
					autoAccepted: p.autoAccepted === true,
				});
				if (p.autoAccepted) {
					// Rings once so the shop starts packing; there is nothing to answer, so no repeat ring.
					await this.notifications.notify(
						shop.ownerUserId,
						'orderAutoAcceptedShop',
						{ ...base, count: p.itemsCount ?? 0 },
						{ ...opts, push: 'orders' },
					);
					await toBuyer('orderPlacedBuyer');
					return;
				}
				await this.notifications.notify(
					shop.ownerUserId,
					'orderPlacedShop',
					{ ...base, count: p.itemsCount ?? 0 },
					{
						...opts,
						push: 'orders',
						repushIfNoAck: true,
					},
				);
				await toBuyer('orderPlacedBuyer'); // inbox only
				return;
			case 'order.reminder':
				return void (await toShop('orderReminderShop', { ...opts, push: 'orders' }));
			case 'order.confirmed': {
				const order = await this.prisma.order.findUnique({
					where: { id: p.orderId },
					select: { prepMinutes: true },
				});
				return void (await toBuyer(
					'orderConfirmedBuyer',
					{ ...opts, push: 'updates' },
					{ minutes: order?.prepMinutes ?? 15 },
				));
			}
			case 'order.rejected':
				return void (await toBuyer('orderRejectedBuyer', { ...opts, push: 'updates' }, why()));
			case 'order.cancelled':
				if (p.reason === 'SHOP_TIMEOUT') {
					await toBuyer('orderTimeoutBuyer', { ...opts, push: 'updates' });
					await toShop('orderTimeoutShop', { ...opts, push: 'updates' });
				} else if (p.actor === 'BUYER') {
					await toShop('orderCancelledShop', { ...opts, push: 'orders' });
				} else {
					await toBuyer('orderCancelledBuyer', { ...opts, push: 'updates' }, why());
					// A shop cancelled because its owner was suspended or banned is not told (logged out).
					if (p.actor === 'ADMIN' && p.reason !== 'SHOP_UNAVAILABLE')
						await toShop('orderCancelledShop', { ...opts, push: 'orders' });
				}
				return;
			case 'order.ready':
				return void (await toBuyer('orderReadyBuyer', { ...opts, push: 'updates' }));
			case 'order.out_for_delivery': {
				// The buyer needs the delivery code at the door: push + inbox (it is also on the order screen).
				const code = (await this.orders.deliveryCodeFor(p.orderId)) ?? '';
				await toBuyer('orderOutForDeliveryBuyer', { ...opts, push: 'updates' }, { code });
				return;
			}
			case 'order.delivered':
				await toBuyer('orderDeliveredBuyer', { ...opts, push: 'updates' });
				await toShop('orderDeliveredShop', { ...opts, push: 'updates' });
				return;
			case 'order.delivery_failed':
				return void (await toBuyer(
					'orderDeliveryFailedBuyer',
					{ ...opts, push: 'updates' },
					why(),
				));
			default:
				return; // returned / completed: live hint only
		}
	}

	/** Tracked stock fell to LOW_STOCK_AT or below (D-105): tell the shop owner once. */
	private async onLowStock(event: PublishedEvent) {
		const p = event.payload as { shopId: string; productId: string; name: string; left: number };
		const shop = await this.prisma.shop.findUnique({
			where: { id: p.shopId },
			select: { ownerUserId: true },
		});
		if (!shop) return;
		await this.notifications.notify(
			shop.ownerUserId,
			p.left > 0 ? 'lowStockShop' : 'soldOutShop',
			{ name: p.name, left: p.left },
			{ eventId: event.eventId, push: 'updates', data: { productId: p.productId } },
		);
	}

	private async onAutoAcceptStopped(event: PublishedEvent) {
		const p = event.payload as { shopId: string; userId: string; by: 'SYSTEM' | 'ADMIN' };
		await this.notifications.notify(
			p.userId,
			p.by === 'ADMIN' ? 'autoAcceptStoppedByStaff' : 'autoAcceptStopped',
			{},
			{ eventId: event.eventId, push: 'updates', data: { shopId: p.shopId } },
		);
	}

	private async onShopStatus(event: PublishedEvent, key: 'shopSuspended' | 'shopRestored') {
		const p = event.payload as { shopId: string; userId: string; source: 'ACCOUNT' | 'STAFF' };
		// A banned or suspended account is logged out; it gets nothing about the shop it lost with it.
		if (p.source === 'ACCOUNT' && key === 'shopSuspended') return;
		await this.notifications.notify(
			p.userId,
			key,
			{},
			{ eventId: event.eventId, push: 'updates', data: { shopId: p.shopId } },
		);
	}

	private async onSecurity(
		event: PublishedEvent,
		key: 'securityResetCodeIssued' | 'securityPasswordChanged',
	) {
		const p = event.payload as { userId: string };
		await this.notifications.notify(p.userId, key, {}, { eventId: event.eventId, push: 'updates' });
	}

	private async onVerification(
		event: PublishedEvent,
		key: 'verificationApproved' | 'verificationRejected' | 'verificationNeedsInfo',
	) {
		const p = event.payload as { shopId: string; userId: string };
		await this.notifications.notify(
			p.userId,
			key,
			{},
			{
				eventId: event.eventId,
				push: 'updates',
				data: { shopId: p.shopId },
			},
		);
	}
}
