/**
 * Order status rules (docs/plan/08-orders-and-delivery.md §1).
 * SYSTEM = background jobs and the delivery module (e.g. rider pickup moves the order on).
 */
import { OrderStatus } from '../enums';
import { defineMachine } from './machine';

export const orderMachine = defineMachine<OrderStatus>({
	name: 'order',
	states: OrderStatus.values,
	initial: 'PLACED',
	terminal: ['REJECTED', 'CANCELLED', 'RETURNED', 'COMPLETED'],
	transitions: [
		{
			from: 'PLACED',
			to: 'CONFIRMED',
			actors: ['SHOP', 'SYSTEM'],
			description: 'Shop accepts the order, or auto-accept does it for a proven shop (D-095)',
		},
		{ from: 'PLACED', to: 'REJECTED', actors: ['SHOP'], description: 'Shop rejects with a reason' },
		{
			from: 'PLACED',
			to: 'CANCELLED',
			actors: ['BUYER', 'SYSTEM', 'ADMIN'],
			description: 'Buyer cancels, shop did not answer in time, or admin cancels',
		},
		{
			from: 'CONFIRMED',
			to: 'READY_FOR_PICKUP',
			actors: ['SHOP'],
			description: 'Shop has packed the order',
		},
		{
			from: 'CONFIRMED',
			to: 'CANCELLED',
			actors: ['BUYER', 'SHOP', 'ADMIN'],
			description: 'Cancelled before packing (shop must give a reason)',
		},
		{
			from: 'READY_FOR_PICKUP',
			to: 'OUT_FOR_DELIVERY',
			actors: ['SYSTEM', 'SHOP', 'RIDER'],
			description: 'Rider picked up with the pickup code, or shop started its own delivery',
		},
		{
			from: 'READY_FOR_PICKUP',
			to: 'CANCELLED',
			actors: ['ADMIN'],
			description: 'Only an admin can cancel once the parcel is packed',
		},
		{
			from: 'OUT_FOR_DELIVERY',
			to: 'DELIVERED',
			actors: ['SYSTEM', 'SHOP', 'RIDER'],
			description: "Buyer's delivery code verified (rider via SYSTEM, or shop self-delivery)",
		},
		{
			from: 'OUT_FOR_DELIVERY',
			to: 'DELIVERY_FAILED',
			actors: ['SYSTEM', 'SHOP', 'ADMIN', 'RIDER'],
			description: 'Buyer unreachable or refused the parcel',
		},
		{
			from: 'DELIVERY_FAILED',
			to: 'RETURNED',
			actors: ['SYSTEM', 'SHOP', 'ADMIN', 'RIDER'],
			description: 'Parcel back at the shop (return code confirmed)',
		},
		{
			from: 'DELIVERED',
			to: 'COMPLETED',
			actors: ['SYSTEM'],
			description: '24 hours passed with no open problem report',
		},
		{
			from: 'DELIVERED',
			to: 'DISPUTED',
			actors: ['BUYER', 'SHOP', 'ADMIN'],
			description: 'A problem report (ticket) was opened',
		},
		{ from: 'DISPUTED', to: 'COMPLETED', actors: ['ADMIN'], description: 'Dispute resolved' },
	],
});

/** Statuses in which stock taken by the order is given back to the shop. */
export const ORDER_STATUSES_RESTORING_STOCK = ['REJECTED', 'CANCELLED', 'RETURNED'] as const;
