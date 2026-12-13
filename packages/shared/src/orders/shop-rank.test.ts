import { describe, expect, it } from 'vitest';
import { compareShopsForBuyer, shopRankScore, smoothedStars } from './shop-rank';

const shop = (
	name: string,
	ratingAvg: number,
	ratingCount: number,
	extra: { isOpenNow?: boolean; distanceM?: number } = {},
) => ({ name, ratingAvg, ratingCount, isOpenNow: true, distanceM: 1000, ...extra });

describe('shop ranking by rating (D-099)', () => {
	it('a new shop starts at 3.5 stars; real reviews pull it from there', () => {
		expect(smoothedStars({ ratingAvg: 0, ratingCount: 0 })).toBe(3.5);
		expect(shopRankScore({ ratingAvg: 0, ratingCount: 0 })).toBe(0.625);
		expect(smoothedStars({ ratingAvg: 5, ratingCount: 1 })).toBe(3.75);
		expect(smoothedStars({ ratingAvg: 4.6, ratingCount: 200 })).toBe(4.57);
	});

	it('many good reviews beat one perfect review; a poor shop goes below a new one', () => {
		expect(shopRankScore({ ratingAvg: 4.6, ratingCount: 200 })).toBeGreaterThan(
			shopRankScore({ ratingAvg: 5, ratingCount: 1 }),
		);
		expect(shopRankScore({ ratingAvg: 2.5, ratingCount: 40 })).toBeLessThan(
			shopRankScore({ ratingAvg: 0, ratingCount: 0 }),
		);
	});

	it('lists open shops first, then by rating, then reviews, then distance; nobody is dropped', () => {
		const shops = [
			shop('closed but great', 5, 300, { isOpenNow: false }),
			shop('near, poor', 2, 30, { distanceM: 100 }),
			shop('new', 0, 0),
			shop('great', 4.8, 120, { distanceM: 4000 }),
			shop('good', 4.3, 50),
			shop('good, nearer', 4.3, 50, { distanceM: 500 }),
		];
		expect([...shops].sort(compareShopsForBuyer).map((s) => s.name)).toEqual([
			'great',
			'good, nearer',
			'good',
			'new',
			'near, poor',
			'closed but great',
		]);
	});
});
