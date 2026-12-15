import { describe, expect, it } from 'vitest';
import { DeliveryStatus, OrderStatus } from '../enums';
import { deliveryMachine } from './delivery';
import { InvalidTransitionError } from './machine';
import { orderMachine } from './order';

describe('order status rules', () => {
	it('happy path with a platform rider', () => {
		const path = [
			['PLACED', 'CONFIRMED', 'SHOP'],
			['CONFIRMED', 'READY_FOR_PICKUP', 'SHOP'],
			['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'SYSTEM'],
			['OUT_FOR_DELIVERY', 'DELIVERED', 'SYSTEM'],
			['DELIVERED', 'COMPLETED', 'SYSTEM'],
		] as const;
		for (const [from, to, actor] of path) expect(orderMachine.can(from, to, actor)).toBe(true);
	});

	it('an order cannot jump from PLACED straight to DELIVERED', () => {
		expect(orderMachine.can('PLACED', 'DELIVERED', 'ADMIN')).toBe(false);
		expect(() => orderMachine.assert('PLACED', 'DELIVERED', 'ADMIN')).toThrow(
			InvalidTransitionError,
		);
	});

	it('a cancelled order cannot be accepted', () => {
		expect(orderMachine.can('CANCELLED', 'CONFIRMED', 'SHOP')).toBe(false);
		expect(orderMachine.isTerminal('CANCELLED')).toBe(true);
		expect(orderMachine.next('CANCELLED', 'ADMIN')).toEqual([]);
	});

	it('the buyer cannot accept their own order, and cannot cancel once packed', () => {
		expect(orderMachine.can('PLACED', 'CONFIRMED', 'BUYER')).toBe(false);
		expect(orderMachine.can('READY_FOR_PICKUP', 'CANCELLED', 'BUYER')).toBe(false);
		expect(orderMachine.can('READY_FOR_PICKUP', 'CANCELLED', 'ADMIN')).toBe(true);
	});

	it('the shop timeout auto-cancel is a SYSTEM action', () => {
		expect(orderMachine.can('PLACED', 'CANCELLED', 'SYSTEM')).toBe(true);
	});

	it('next() gives the buttons each person sees', () => {
		expect(orderMachine.next('PLACED', 'SHOP').sort()).toEqual(['CONFIRMED', 'REJECTED']);
		expect(orderMachine.next('PLACED', 'BUYER')).toEqual(['CANCELLED']);
		expect(orderMachine.next('DELIVERED', 'BUYER')).toEqual(['DISPUTED']);
	});

	it('assert returns the transition and the error carries the details', () => {
		expect(orderMachine.assert('PLACED', 'CONFIRMED', 'SHOP').description).toMatch(/accepts/);
		try {
			orderMachine.assert('COMPLETED', 'PLACED', 'ADMIN');
		} catch (error) {
			expect(error).toBeInstanceOf(InvalidTransitionError);
			const e = error as InvalidTransitionError;
			expect([e.code, e.machine, e.from, e.to, e.actor]).toEqual([
				'INVALID_STATE_TRANSITION',
				'order',
				'COMPLETED',
				'PLACED',
				'ADMIN',
			]);
		}
	});

	it('every non-terminal status has a way forward and every status is reachable', () => {
		for (const status of OrderStatus.values) {
			const outgoing = orderMachine.transitions.filter((t) => t.from === status);
			expect(outgoing.length > 0 || orderMachine.isTerminal(status)).toBe(true);
			const incoming = orderMachine.transitions.some((t) => t.to === status);
			expect(incoming || status === orderMachine.initial).toBe(true);
		}
	});
});

describe('delivery status rules', () => {
	it('rider happy path', () => {
		const path = [
			['SEARCHING', 'ASSIGNED'],
			['ASSIGNED', 'AT_PICKUP'],
			['AT_PICKUP', 'PICKED_UP'],
			['PICKED_UP', 'AT_DROP'],
			['AT_DROP', 'DELIVERED'],
		] as const;
		for (const [from, to] of path) expect(deliveryMachine.can(from, to, 'RIDER')).toBe(true);
	});

	it('a rider cannot skip the pickup code step', () => {
		expect(deliveryMachine.can('ASSIGNED', 'PICKED_UP', 'RIDER')).toBe(false);
		expect(deliveryMachine.can('AT_PICKUP', 'DELIVERED', 'RIDER')).toBe(false);
	});

	it('no rider found → shop can search again or cancel', () => {
		expect(deliveryMachine.next('NO_RIDER_FOUND', 'SHOP').sort()).toEqual([
			'CANCELLED',
			'SEARCHING',
		]);
		expect(deliveryMachine.can('SEARCHING', 'NO_RIDER_FOUND', 'SHOP')).toBe(false);
	});

	it('a stopped rider’s job goes back to dispatch only before pickup (D-113)', () => {
		expect(deliveryMachine.can('ASSIGNED', 'SEARCHING', 'SYSTEM')).toBe(true);
		expect(deliveryMachine.can('AT_PICKUP', 'SEARCHING', 'SYSTEM')).toBe(true);
		expect(deliveryMachine.can('PICKED_UP', 'SEARCHING', 'SYSTEM')).toBe(false);
		expect(deliveryMachine.can('AT_DROP', 'SEARCHING', 'SYSTEM')).toBe(false);
	});

	it('the shop may ask again after cancelling the search; nobody else revives a cancelled job (D-116)', () => {
		expect(deliveryMachine.can('CANCELLED', 'SEARCHING', 'SHOP')).toBe(true);
		for (const actor of ['RIDER', 'ADMIN', 'SYSTEM', 'BUYER'] as const)
			expect(deliveryMachine.can('CANCELLED', 'SEARCHING', actor)).toBe(false);
		expect(deliveryMachine.next('CANCELLED', 'SHOP')).toEqual(['SEARCHING']);
		expect(deliveryMachine.isTerminal('CANCELLED')).toBe(false);
	});

	it('failed delivery returns to the shop', () => {
		expect(deliveryMachine.can('AT_DROP', 'FAILED', 'RIDER')).toBe(true);
		expect(deliveryMachine.can('FAILED', 'RETURNING', 'RIDER')).toBe(true);
		expect(deliveryMachine.can('RETURNING', 'RETURNED', 'RIDER')).toBe(true);
		expect(deliveryMachine.isTerminal('RETURNED')).toBe(true);
	});

	it('every non-terminal status has a way forward and every status is reachable', () => {
		for (const status of DeliveryStatus.values) {
			const outgoing = deliveryMachine.transitions.filter((t) => t.from === status);
			expect(outgoing.length > 0 || deliveryMachine.isTerminal(status)).toBe(true);
			const incoming = deliveryMachine.transitions.some((t) => t.to === status);
			expect(incoming || status === deliveryMachine.initial).toBe(true);
		}
	});
});

describe('verification machine', () => {
	it('lets the owner submit and resubmit, and only staff decide', async () => {
		const { verificationMachine, VERIFICATION_EDITABLE } = await import('./verification');
		expect(verificationMachine.can('DRAFT', 'SUBMITTED', 'SHOP')).toBe(true);
		expect(verificationMachine.can('SUBMITTED', 'APPROVED', 'ADMIN')).toBe(false); // claim first
		expect(verificationMachine.next('UNDER_REVIEW', 'ADMIN').sort()).toEqual([
			'APPROVED',
			'NEEDS_INFO',
			'REJECTED',
		]);
		expect(verificationMachine.can('UNDER_REVIEW', 'APPROVED', 'SHOP')).toBe(false);
		expect(verificationMachine.can('NEEDS_INFO', 'SUBMITTED', 'SHOP')).toBe(true);
		expect(verificationMachine.can('REJECTED', 'DRAFT', 'SHOP')).toBe(true);
		expect(verificationMachine.isTerminal('APPROVED')).toBe(true);
		expect(VERIFICATION_EDITABLE).toEqual(['DRAFT', 'NEEDS_INFO']);
	});
});

describe('every machine, exhaustively (QA-M21)', () => {
	const actors = ['BUYER', 'SHOP', 'RIDER', 'ADMIN', 'SYSTEM'] as const;
	const machines = [
		['order', orderMachine, OrderStatus.values],
		['delivery', deliveryMachine, DeliveryStatus.values],
	] as const;
	it.each(machines)(
		'%s: can() is true exactly for the listed (from, to, actor) and terminal states never move',
		(_n, machine, states) => {
			const listed = new Set(
				machine.transitions.flatMap((tr) => tr.actors.map((a) => `${tr.from}>${tr.to}>${a}`)),
			);
			let checked = 0;
			for (const from of states)
				for (const to of states)
					for (const actor of actors) {
						checked++;
						const key = `${from}>${to}>${actor}`;
						expect(machine.can(from as never, to as never, actor), key).toBe(listed.has(key));
						if (!listed.has(key))
							expect(() => machine.assert(from as never, to as never, actor), key).toThrow(
								InvalidTransitionError,
							);
					}
			expect(checked).toBe(states.length * states.length * actors.length);
			for (const t of machine.terminal)
				expect(
					machine.transitions.filter(
						(tr) => tr.from === t && !(machine.name === 'order' && t === 'COMPLETED'),
					),
				).toEqual([]);
			for (const tr of machine.transitions) expect(states as readonly string[]).toContain(tr.to);
		},
	);
});
