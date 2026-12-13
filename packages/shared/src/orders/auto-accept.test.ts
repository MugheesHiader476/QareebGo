import { describe, expect, it } from 'vitest';
import { acceptanceRateBps, autoAcceptAllowed, autoAcceptShouldStop } from './auto-accept';

describe('auto-accept rules (D-095)', () => {
	it('acceptance rate in basis points, null with no decided orders', () => {
		expect(acceptanceRateBps({ keptCount: 9, droppedCount: 1 })).toBe(9_000);
		expect(acceptanceRateBps({ keptCount: 2, droppedCount: 1 })).toBe(6_666);
		expect(acceptanceRateBps({ keptCount: 0, droppedCount: 0 })).toBeNull();
	});

	it('needs 20 delivered orders and at least 90 %', () => {
		expect(autoAcceptAllowed({ deliveredCount: 20, keptCount: 9, droppedCount: 1 })).toBe(true);
		expect(autoAcceptAllowed({ deliveredCount: 19, keptCount: 9, droppedCount: 1 })).toBe(false);
		expect(autoAcceptAllowed({ deliveredCount: 50, keptCount: 89, droppedCount: 11 })).toBe(false);
		expect(autoAcceptAllowed({ deliveredCount: 50, keptCount: 0, droppedCount: 0 })).toBe(false);
	});

	it('stops below 90 %, keeps when there is no data', () => {
		expect(autoAcceptShouldStop({ deliveredCount: 50, keptCount: 89, droppedCount: 11 })).toBe(
			true,
		);
		expect(autoAcceptShouldStop({ deliveredCount: 50, keptCount: 9, droppedCount: 1 })).toBe(false);
		expect(autoAcceptShouldStop({ deliveredCount: 50, keptCount: 0, droppedCount: 0 })).toBe(false);
	});
});
