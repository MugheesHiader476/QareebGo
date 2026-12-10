/**
 * Order status → tracker stage (redesign F3). One mapping for the order list and the order page:
 * every live status has its own stage, so "Packed" never lights up the "Packing" step.
 * Ended orders (rejected, cancelled, failed, returned, disputed) have no stage — the tracker hides.
 */
import type { OrderStatus } from '@qareebgo/shared';

export const ORDER_STAGES = ['placed', 'packing', 'packed', 'onTheWay', 'delivered'] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

export const STAGE_OF: Partial<Record<OrderStatus, number>> = {
	PLACED: 0,
	CONFIRMED: 1,
	READY_FOR_PICKUP: 2,
	OUT_FOR_DELIVERY: 3,
	DELIVERED: 4,
	COMPLETED: 4,
};
