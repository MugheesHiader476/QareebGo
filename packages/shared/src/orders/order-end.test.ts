import { describe, expect, it } from 'vitest';
import { DELIVERY_FAIL_REASONS } from '../contracts/riders';
import { SHOP_REJECT_REASONS } from '../contracts/orders';
import { explainOrderEnd, ORDER_END_TEXTS, orderEndKey } from './order-end';

const ev = (toStatus: string, actorType: string, reason: string | null = null) => ({
	toStatus,
	actorType,
	reason,
});

describe('why an order ended (D-101)', () => {
	it('every reason a shop or rider can pick has its own sentence in both languages', () => {
		for (const code of SHOP_REJECT_REASONS) {
			expect(orderEndKey('REJECTED', 'SHOP', code)).toBe(`SHOP_REJECT_${code}`);
			expect(orderEndKey('CANCELLED', 'SHOP', code)).toBe(`SHOP_CANCEL_${code}`);
		}
		for (const code of DELIVERY_FAIL_REASONS)
			expect(orderEndKey('DELIVERY_FAILED', 'RIDER', code)).toBe(`FAILED_${code}`);
		for (const text of Object.values(ORDER_END_TEXTS)) {
			expect(text.en.length).toBeGreaterThan(10);
			expect(text.ur.length).toBeGreaterThan(10);
		}
	});

	it('the automatic 5-minute cancel, buyer, staff and unknown codes', () => {
		expect(orderEndKey('CANCELLED', 'SYSTEM', 'SHOP_TIMEOUT')).toBe('SHOP_TIMEOUT');
		expect(orderEndKey('CANCELLED', 'SYSTEM', 'NO_RIDER')).toBe('SYSTEM');
		expect(orderEndKey('CANCELLED', 'BUYER', 'CHANGED_MIND')).toBe('BUYER');
		expect(orderEndKey('CANCELLED', 'ADMIN', 'FRAUD')).toBe('ADMIN');
		expect(orderEndKey('REJECTED', 'SHOP', 'SOMETHING_NEW')).toBe('SHOP_REJECT_OTHER');
		expect(orderEndKey('DELIVERED', 'RIDER', null)).toBeNull();
	});

	it('a shop whose owner was suspended or banned says so, not "the team cancelled" (D-113)', () => {
		expect(orderEndKey('CANCELLED', 'ADMIN', 'SHOP_UNAVAILABLE')).toBe('SHOP_UNAVAILABLE');
		expect(ORDER_END_TEXTS.SHOP_UNAVAILABLE.en).toContain('no longer available');
		expect(ORDER_END_TEXTS.SHOP_UNAVAILABLE.ur.length).toBeGreaterThan(10);
	});

	it('reads who and why from the order timeline', () => {
		const timeout = explainOrderEnd({
			status: 'CANCELLED',
			cancelReasonCode: 'SHOP_TIMEOUT',
			timeline: [ev('PLACED', 'BUYER'), ev('CANCELLED', 'SYSTEM', 'SHOP_TIMEOUT')],
		});
		expect(timeout).toMatchObject({ key: 'SHOP_TIMEOUT', owesNothing: true });

		const shopCancel = explainOrderEnd({
			status: 'CANCELLED',
			cancelReasonCode: 'OUT_OF_STOCK',
			timeline: [
				ev('PLACED', 'BUYER'),
				ev('CONFIRMED', 'SHOP'),
				ev('CANCELLED', 'SHOP', 'OUT_OF_STOCK'),
			],
		});
		expect(shopCancel?.key).toBe('SHOP_CANCEL_OUT_OF_STOCK');

		const returned = explainOrderEnd({
			status: 'RETURNED',
			cancelReasonCode: null,
			timeline: [
				ev('OUT_FOR_DELIVERY', 'RIDER'),
				ev('DELIVERY_FAILED', 'RIDER', 'WRONG_ADDRESS'),
				ev('RETURNED', 'SHOP'),
			],
		});
		expect(returned).toMatchObject({ key: 'FAILED_WRONG_ADDRESS', owesNothing: false });
		expect(
			explainOrderEnd({ status: 'CONFIRMED', cancelReasonCode: null, timeline: [] }),
		).toBeNull();
	});
});
