import { beforeEach, describe, expect, it } from 'vitest';
import { useRing } from './ring';

describe('new-order alarm', () => {
	beforeEach(() => useRing.setState({ ringing: [], rung: new Set() }));

	it('rings each order once, even when socket, push and poll all report it', () => {
		const order = { orderId: 'a', orderNo: 'QG-000001' };
		useRing.getState().ring(order);
		useRing.getState().ring(order);
		expect(useRing.getState().ringing).toHaveLength(1);
	});

	it('silencing sticks — the next poll does not ring the same order again', () => {
		useRing.getState().ring({ orderId: 'a', orderNo: 'QG-000001' });
		useRing.getState().stop();
		useRing.getState().ring({ orderId: 'a', orderNo: 'QG-000001' });
		expect(useRing.getState().ringing).toEqual([]);
		useRing.getState().ring({ orderId: 'b', orderNo: 'QG-000002' });
		expect(useRing.getState().ringing.map((r) => r.orderId)).toEqual(['b']);
	});

	it('opening one order stops only that one', () => {
		useRing.getState().ring({ orderId: 'a', orderNo: '1' });
		useRing.getState().ring({ orderId: 'b', orderNo: '2' });
		useRing.getState().stop('a');
		expect(useRing.getState().ringing.map((r) => r.orderId)).toEqual(['b']);
	});
});
