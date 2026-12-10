import { OrderStatus } from '@qareebgo/shared';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ur } from '../i18n/ur';
import { ORDER_STAGES, STAGE_OF } from './order-stage';

describe('order tracker stages', () => {
	it('packed orders light up the "Packed" stage, not "Packing" (F3)', () => {
		expect(ORDER_STAGES[STAGE_OF.CONFIRMED!]).toBe('packing');
		expect(ORDER_STAGES[STAGE_OF.READY_FOR_PICKUP!]).toBe('packed');
		expect(ORDER_STAGES[STAGE_OF.OUT_FOR_DELIVERY!]).toBe('onTheWay');
	});

	it('every live status has its own stage, in order', () => {
		const live = [
			'PLACED',
			'CONFIRMED',
			'READY_FOR_PICKUP',
			'OUT_FOR_DELIVERY',
			'DELIVERED',
		] as const;
		expect(live.map((s) => STAGE_OF[s])).toEqual([0, 1, 2, 3, 4]);
	});

	it('ended orders have no stage, so the tracker never implies progress', () => {
		for (const s of ['REJECTED', 'CANCELLED', 'DELIVERY_FAILED', 'RETURNED', 'DISPUTED'] as const) {
			expect(STAGE_OF[s]).toBeUndefined();
		}
		expect(OrderStatus.values.length).toBe(11);
	});

	it('every stage has a label in both languages', () => {
		for (const s of ORDER_STAGES) {
			expect(en.orders.stage[s]).toBeTruthy();
			expect(ur.orders.stage[s]).toBeTruthy();
		}
	});
});
