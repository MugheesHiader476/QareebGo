/**
 * Delivery (rider job) status rules (docs/plan/08-orders-and-delivery.md §2).
 * Shop self-delivery skips SEARCHING/ASSIGNED and does not use this machine's rider steps.
 * An order has one delivery row: when the shop asks for a rider again after cancelling the search,
 * that row goes CANCELLED → SEARCHING (D-116), so CANCELLED is not terminal here.
 */
import { DeliveryStatus } from '../enums';
import { defineMachine } from './machine';

export const deliveryMachine = defineMachine<DeliveryStatus>({
	name: 'delivery',
	states: DeliveryStatus.values,
	initial: 'SEARCHING',
	terminal: ['DELIVERED', 'RETURNED'],
	transitions: [
		{
			from: 'SEARCHING',
			to: 'ASSIGNED',
			actors: ['RIDER', 'ADMIN'],
			description: 'A rider accepted the job (first wins), or admin assigned one',
		},
		{
			from: 'SEARCHING',
			to: 'NO_RIDER_FOUND',
			actors: ['SYSTEM'],
			description: 'All offer waves ended without an accept',
		},
		{
			from: 'CANCELLED',
			to: 'SEARCHING',
			actors: ['SHOP'],
			description: 'Shop asks for a rider again after the search was cancelled (same delivery row)',
		},
		{
			from: 'NO_RIDER_FOUND',
			to: 'SEARCHING',
			actors: ['SHOP', 'ADMIN'],
			description: 'Search again (optionally with a bonus)',
		},
		{
			from: 'ASSIGNED',
			to: 'SEARCHING',
			actors: ['RIDER', 'ADMIN', 'SYSTEM'],
			description:
				'Rider dropped the job before pickup (penalty) or admin unassigned, or the system released it because the rider was suspended (D-113)',
		},
		{
			from: 'AT_PICKUP',
			to: 'SEARCHING',
			actors: ['RIDER', 'ADMIN', 'SYSTEM'],
			description:
				'Rider dropped the job at the shop (penalty) or admin unassigned, or the system released it because the rider was suspended (D-113)',
		},
		{
			from: 'ASSIGNED',
			to: 'AT_PICKUP',
			actors: ['RIDER'],
			description: 'Rider arrived at the shop',
		},
		{
			from: 'AT_PICKUP',
			to: 'PICKED_UP',
			actors: ['RIDER'],
			description: 'Pickup code entered and parcel photo taken',
		},
		{
			from: 'PICKED_UP',
			to: 'AT_DROP',
			actors: ['RIDER'],
			description: 'Rider arrived at the buyer',
		},
		{
			from: 'AT_DROP',
			to: 'DELIVERED',
			actors: ['RIDER'],
			description: "Buyer's delivery code entered, cash collected, photo taken",
		},
		{
			from: 'AT_DROP',
			to: 'FAILED',
			actors: ['RIDER', 'ADMIN'],
			description: 'Buyer unreachable or refused',
		},
		{
			from: 'PICKED_UP',
			to: 'FAILED',
			actors: ['RIDER', 'ADMIN'],
			description: 'Incident on the way (accident, damage)',
		},
		{
			from: 'FAILED',
			to: 'RETURNING',
			actors: ['RIDER', 'SYSTEM'],
			description: 'Parcel is being taken back to the shop',
		},
		{
			from: 'RETURNING',
			to: 'RETURNED',
			actors: ['RIDER', 'ADMIN'],
			description: "Shop's return code confirmed",
		},
		{
			from: 'SEARCHING',
			to: 'CANCELLED',
			actors: ['SHOP', 'ADMIN', 'SYSTEM'],
			description: 'Order cancelled while searching',
		},
		{
			from: 'NO_RIDER_FOUND',
			to: 'CANCELLED',
			actors: ['SHOP', 'ADMIN', 'SYSTEM'],
			description: 'Shop gave up on a rider (cancel or deliver itself)',
		},
		{
			from: 'ASSIGNED',
			to: 'CANCELLED',
			actors: ['SHOP', 'ADMIN', 'SYSTEM'],
			description: 'Order cancelled before pickup',
		},
		{
			from: 'AT_PICKUP',
			to: 'CANCELLED',
			actors: ['SHOP', 'ADMIN', 'SYSTEM'],
			description: 'Order cancelled while the rider waited at the shop',
		},
	],
});

/** Statuses in which the rider is busy with this job (can't take another in R1). */
export const DELIVERY_STATUSES_RIDER_BUSY = [
	'ASSIGNED',
	'AT_PICKUP',
	'PICKED_UP',
	'AT_DROP',
	'FAILED',
	'RETURNING',
] as const;
