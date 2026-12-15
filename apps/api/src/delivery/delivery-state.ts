/**
 * The ONLY way a delivery (rider job) changes status: shared state machine check, conditional
 * update (a parallel change → 409), a permanent `delivery_events` row and an outbox event in the
 * same transaction (CLAUDE.md rule 3, D-112, D-116). Order status changes that go with it are made by
 * OrdersService.move in the same transaction.
 */
import {
	type Actor,
	DELIVERY_STATUSES_RIDER_BUSY,
	type DeliveryStatus,
	deliveryMachine,
} from '@qareebgo/shared';
import { resolveStaffAlerts } from '../alerts/staff-alerts.service.js';
import { AppError } from '../common/app-error.js';
import type { OutboxService } from '../events/outbox.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Db } from '../prisma/prisma.service.js';

export const RIDER_BUSY: readonly DeliveryStatus[] = DELIVERY_STATUSES_RIDER_BUSY;
/** States in which the shop / buyer see the rider (card, phone, position). */
export const RIDER_VISIBLE: readonly DeliveryStatus[] = [
	'ASSIGNED',
	'AT_PICKUP',
	'PICKED_UP',
	'AT_DROP',
	'FAILED',
	'RETURNING',
];

export type DeliveryRef = {
	id: string;
	status: DeliveryStatus;
	orderId: string;
	riderId: string | null;
};
export type OrderRef = { id: string; orderNo: string; shopId: string; buyerUserId: string };

export async function moveDelivery(
	tx: Db,
	outbox: OutboxService,
	d: DeliveryRef,
	order: OrderRef,
	to: DeliveryStatus,
	actor: Actor,
	opts: {
		data?: Prisma.DeliveryUpdateManyMutationInput & { riderId?: string | null };
		reason?: string | null;
		extra?: Record<string, unknown>;
		/** Staff or app user who made the change, when known (kept in delivery_events). */
		actorId?: string | null;
	} = {},
): Promise<void> {
	if (!deliveryMachine.can(d.status, to, actor))
		throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This step is not possible for this job now.', {
			status: d.status,
		});
	const moved = await tx.delivery.updateMany({
		where: { id: d.id, status: d.status },
		data: { ...opts.data, status: to },
	});
	if (moved.count !== 1)
		throw AppError.conflict('DELIVERY_CHANGED', 'This job just changed. Please refresh.');
	const riderId = opts.data && 'riderId' in opts.data ? opts.data.riderId : d.riderId;
	// A rider took the job: "no rider found again" no longer applies (D-117).
	if (to === 'ASSIGNED') await resolveStaffAlerts(tx, order.id, ['NO_RIDER_FOUND_AGAIN']);
	await recordDeliveryEvent(tx, {
		deliveryId: d.id,
		orderId: order.id,
		from: d.status,
		to,
		actor,
		actorId: opts.actorId ?? null,
		riderId: riderId ?? null,
		previousRiderId: d.riderId,
		reason: opts.reason ?? null,
	});
	await outbox.add(tx, {
		aggregateType: 'delivery',
		aggregateId: d.id,
		eventType: `delivery.${to.toLowerCase()}`,
		payload: {
			deliveryId: d.id,
			orderId: order.id,
			orderNo: order.orderNo,
			shopId: order.shopId,
			buyerUserId: order.buyerUserId,
			riderId: riderId ?? null,
			previousRiderId: d.riderId,
			from: d.status,
			status: to,
			actor,
			reason: opts.reason ?? null,
			...opts.extra,
		},
	});
}

/**
 * One row of the permanent delivery history (append-only, never purged — D-112). Written only by
 * moveDelivery and by the shop's rider request (a new row, or the order's cancelled row searching
 * again), always in the transaction that changes the status.
 */
export async function recordDeliveryEvent(
	tx: Db,
	e: {
		deliveryId: string;
		orderId: string;
		from: DeliveryStatus | null;
		to: DeliveryStatus;
		actor: Actor;
		actorId: string | null;
		riderId: string | null;
		previousRiderId: string | null;
		reason: string | null;
	},
): Promise<void> {
	await tx.deliveryEvent.create({
		data: {
			deliveryId: e.deliveryId,
			orderId: e.orderId,
			fromStatus: e.from,
			toStatus: e.to,
			actorType: e.actor,
			actorId: e.actorId,
			riderId: e.riderId,
			previousRiderId: e.previousRiderId,
			reason: e.reason,
		},
	});
}
