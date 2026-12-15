/**
 * Delivery events → live hints + notifications (worker; docs/plan/06 §3, 12 §2). Every handler is
 * safe to run twice (NotificationsService dedupes per event; socket hints are harmless).
 *
 *  - delivery.offers        → each rider: `delivery.offer` hint + loud "jobs" push
 *  - delivery.assigned      → shop & buyer: rider found; losing riders: offer revoked
 *  - delivery.no_rider_found→ shop: search again / bonus / deliver yourself
 *  - delivery.searching     → (after a rider dropped) shop told a new rider is being found
 *  - delivery.at_drop       → buyer: rider is at your door
 *  - delivery.returning     → shop: give the rider the return code
 *  - delivery.cancelled     → rider: job cancelled; open offers revoked
 *  - order.cancelled/rejected → stop the search / release the rider
 *  - rider.verification.*, rider.suspended → the rider (a suspended rider's unpicked jobs go back to
 *    dispatch first, D-113)
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { formatPKR } from '@qareebgo/shared';
import { EventBus } from '../events/event-bus.js';
import type { PublishedEvent } from '../events/outbox.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { DispatchService } from './dispatch.service.js';

type DeliveryPayload = {
	deliveryId: string;
	orderId: string;
	orderNo: string;
	shopId: string;
	buyerUserId: string;
	riderId: string | null;
	previousRiderId?: string | null;
	from?: string;
	status: string;
	actor: string;
	reason: string | null;
};

const LIVE_EVENTS = [
	'delivery.searching',
	'delivery.assigned',
	'delivery.no_rider_found',
	'delivery.at_pickup',
	'delivery.picked_up',
	'delivery.at_drop',
	'delivery.delivered',
	'delivery.failed',
	'delivery.returning',
	'delivery.returned',
	'delivery.cancelled',
];

@Injectable()
export class DeliveryEventsHandler implements OnModuleInit {
	constructor(
		private readonly bus: EventBus,
		private readonly prisma: PrismaService,
		private readonly notifications: NotificationsService,
		private readonly realtime: RealtimeService,
		private readonly dispatch: DispatchService,
	) {}

	onModuleInit(): void {
		this.bus.on('delivery.offers', (e) => this.onOffers(e));
		this.bus.on('delivery.offers_revoked', (e) => this.onRevoked(e));
		for (const type of LIVE_EVENTS) this.bus.on(type, (e) => this.onDeliveryEvent(e));
		this.bus.on('order.cancelled', (e) => this.onOrderEnded(e));
		this.bus.on('order.rejected', (e) => this.onOrderEnded(e));
		this.bus.on('rider.verification.approved', (e) => this.onRider(e, 'riderApproved'));
		this.bus.on('rider.verification.rejected', (e) => this.onRider(e, 'riderRejected'));
		this.bus.on('rider.verification.needs_info', (e) => this.onRider(e, 'riderNeedsInfo'));
		this.bus.on('rider.suspended', async (e) => {
			// Hand back jobs not yet picked up first, then tell the rider (D-113).
			const p = e.payload as { riderId: string; reason?: 'STRIKES' | 'ADMIN' | 'ACCOUNT' };
			await this.dispatch.releaseStoppedRider(p.riderId);
			// A banned / suspended account is logged out everywhere; no rider message on top.
			if (p.reason === 'ACCOUNT') return;
			await this.onRider(e, p.reason === 'ADMIN' ? 'riderSuspendedByStaff' : 'riderSuspended');
		});
	}

	private async onOffers(event: PublishedEvent) {
		const p = event.payload as {
			deliveryId: string;
			riderUserIds: string[];
			riderFeePaisa: number;
		};
		const d = await this.prisma.delivery.findUnique({
			where: { id: p.deliveryId },
			include: { order: { select: { orderNo: true, shop: { select: { name: true } } } } },
		});
		if (!d || d.status !== 'SEARCHING') return;
		const km = `${(d.distanceM / 1000).toFixed(1)} km`;
		for (const userId of p.riderUserIds) {
			this.realtime.emit([rooms.user(userId)], 'delivery.offer', {
				deliveryId: d.id,
				riderFeePaisa: Number(d.riderFeePaisa),
				cashToCollectPaisa: Number(d.cashToCollectPaisa),
			});
			await this.notifications.notify(
				userId,
				'jobOffer',
				{ fee: formatPKR(Number(d.riderFeePaisa)), shop: d.order.shop.name, distance: km },
				{
					eventId: event.eventId,
					push: 'jobs',
					data: { deliveryId: d.id, orderNo: d.order.orderNo },
				},
			);
		}
	}

	private onRevoked(event: PublishedEvent) {
		const p = event.payload as { deliveryId: string; riderUserIds: string[]; reason: string };
		if (p.riderUserIds.length)
			this.realtime.emit(p.riderUserIds.map(rooms.user), 'delivery.offer.revoked', {
				deliveryId: p.deliveryId,
				reason: p.reason,
			});
	}

	private async onDeliveryEvent(event: PublishedEvent) {
		const p = event.payload as DeliveryPayload & {
			lostRiderUserIds?: string[];
			riderUserId?: string;
		};
		// Hints: buyer, shop and the staff board refetch the order.
		const hint = {
			orderId: p.orderId,
			deliveryId: p.deliveryId,
			status: p.status,
			at: event.occurredAt,
		};
		this.realtime.emit(
			[rooms.user(p.buyerUserId), rooms.shop(p.shopId), rooms.adminOrders],
			'order.updated',
			hint,
		);
		const riderUserId = await this.userOfRider(p.riderId);
		if (riderUserId) this.realtime.emit([rooms.user(riderUserId)], 'job.updated', hint);

		const shopOwner = await this.prisma.shop.findUnique({
			where: { id: p.shopId },
			select: { ownerUserId: true, name: true },
		});
		const data = { orderId: p.orderId, orderNo: p.orderNo };
		const opts = { eventId: event.eventId, data };
		const values = { orderNo: p.orderNo, shop: shopOwner?.name ?? '' };

		switch (event.eventType) {
			case 'delivery.assigned': {
				if (p.lostRiderUserIds?.length)
					this.realtime.emit(p.lostRiderUserIds.map(rooms.user), 'delivery.offer.revoked', {
						deliveryId: p.deliveryId,
						reason: 'TAKEN',
					});
				const rider = await this.riderName(p.riderId);
				if (shopOwner)
					await this.notifications.notify(
						shopOwner.ownerUserId,
						'riderAssignedShop',
						{ ...values, rider },
						{ ...opts, push: 'updates' },
					);
				await this.notifications.notify(
					p.buyerUserId,
					'riderAssignedBuyer',
					{ ...values, rider },
					{ ...opts, push: 'updates' },
				);
				return;
			}
			case 'delivery.no_rider_found':
				if (shopOwner)
					await this.notifications.notify(shopOwner.ownerUserId, 'noRiderFoundShop', values, {
						...opts,
						push: 'orders',
					});
				return;
			case 'delivery.searching':
				// A rider gave the job back (or staff unassigned): tell the shop a new rider is coming.
				if (p.from && p.from !== 'NO_RIDER_FOUND' && shopOwner)
					await this.notifications.notify(shopOwner.ownerUserId, 'riderDroppedShop', values, {
						...opts,
						push: 'updates',
					});
				return;
			case 'delivery.at_drop':
				await this.notifications.notify(p.buyerUserId, 'riderArrivedBuyer', values, {
					...opts,
					push: 'updates',
				});
				return;
			case 'delivery.returning':
				if (shopOwner)
					await this.notifications.notify(shopOwner.ownerUserId, 'returnStartedShop', values, {
						...opts,
						push: 'orders',
					});
				return;
			case 'delivery.cancelled': {
				const offered = await this.prisma.deliveryOffer.findMany({
					where: {
						deliveryId: p.deliveryId,
						respondedAt: { gte: new Date(Date.now() - 10 * 60_000) },
					},
					select: { rider: { select: { userId: true } } },
				});
				const users = offered.map((o) => o.rider.userId);
				if (users.length)
					this.realtime.emit(users.map(rooms.user), 'delivery.offer.revoked', {
						deliveryId: p.deliveryId,
						reason: 'CANCELLED',
					});
				const previous = await this.userOfRider(p.previousRiderId ?? null);
				if (previous)
					await this.notifications.notify(previous, 'jobCancelledRider', values, {
						...opts,
						push: 'updates',
					});
				return;
			}
			default:
				return;
		}
	}

	private async onOrderEnded(event: PublishedEvent) {
		const p = event.payload as { orderId: string; reason: string | null };
		await this.dispatch.cancelForOrder(p.orderId, p.reason);
	}

	private async onRider(
		event: PublishedEvent,
		key:
			| 'riderApproved'
			| 'riderRejected'
			| 'riderNeedsInfo'
			| 'riderSuspended'
			| 'riderSuspendedByStaff',
	) {
		const p = event.payload as { userId: string };
		if (!p.userId) return;
		await this.notifications.notify(
			p.userId,
			key,
			{},
			{ eventId: event.eventId, push: 'updates', data: {} },
		);
	}

	private async userOfRider(riderId: string | null): Promise<string | null> {
		if (!riderId) return null;
		const r = await this.prisma.riderProfile.findUnique({
			where: { id: riderId },
			select: { userId: true },
		});
		return r?.userId ?? null;
	}

	private async riderName(riderId: string | null): Promise<string> {
		if (!riderId) return '';
		const r = await this.prisma.riderProfile.findUnique({
			where: { id: riderId },
			select: { user: { select: { fullName: true } } },
		});
		return r?.user.fullName?.split(' ')[0] ?? '';
	}
}
