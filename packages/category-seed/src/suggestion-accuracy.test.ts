/**
 * Task 2.3 acceptance: the deterministic suggester (no AI) must put the right category in its
 * top 3 for ≥ 80 % of a labelled set of real-looking shopkeeper inputs, in < 50 ms (p95).
 * `suggestion-test-set.json`: 388 typical inputs + 40 "hard" ones (misspellings, unusual spellings)
 * written without looking at the keyword lists; both groups are reported separately.
 */
import { buildKeywordIndex, scoreText } from '@qareebgo/shared';
import { describe, expect, it } from 'vitest';
import testSet from '../suggestion-test-set.json';
import { leafCategories } from './tree';

type Item = { text: string; expected: string; hard?: boolean };
const items = testSet as Item[];

const leaves = leafCategories();
const index = buildKeywordIndex(
	leaves.map((leaf) => ({
		id: leaf.slug,
		names: [leaf.nameEn, leaf.nameUr, leaf.nameRoman],
		keywords: leaf.keywords.map((k) => ({ term: k.term, weight: 2 })),
	})),
);

function accuracy(group: Item[]) {
	let top1 = 0;
	let top3 = 0;
	for (const item of group) {
		const ids = scoreText(index, item.text).map((s) => s.categoryId);
		if (ids[0] === item.expected) top1 += 1;
		if (ids.includes(item.expected)) top3 += 1;
	}
	return { top1: top1 / group.length, top3: top3 / group.length };
}

describe('category suggester accuracy (task 2.3)', () => {
	it('the labelled set has at least 300 items and covers every leaf category', () => {
		expect(items.length).toBeGreaterThanOrEqual(300);
		const slugs = new Set(leaves.map((l) => l.slug));
		for (const item of items) expect(slugs.has(item.expected), item.expected).toBe(true);
		for (const slug of slugs)
			expect(
				items.some((i) => i.expected === slug),
				slug,
			).toBe(true);
	});

	it('≥ 80 % top-3 on the whole set, and on the hard (misspelt) items alone', () => {
		const all = accuracy(items);
		const hard = accuracy(items.filter((i) => i.hard));
		// eslint-disable-next-line no-console -- the measured numbers belong in the test output
		console.info(
			`suggester: top-1 ${(all.top1 * 100).toFixed(1)} %, top-3 ${(all.top3 * 100).toFixed(1)} % of ${items.length}; ` +
				`hard items top-3 ${(hard.top3 * 100).toFixed(1)} %`,
		);
		expect(all.top3).toBeGreaterThanOrEqual(0.8);
		expect(hard.top3).toBeGreaterThanOrEqual(0.8);
	});

	it('answers in under 50 ms (p95) without the AI', () => {
		const times: number[] = [];
		for (let round = 0; round < 3; round += 1) {
			for (const item of items) {
				const start = performance.now();
				scoreText(index, item.text);
				times.push(performance.now() - start);
			}
		}
		times.sort((a, b) => a - b);
		const p95 = times[Math.floor(times.length * 0.95)] as number;
		// eslint-disable-next-line no-console -- the measured numbers belong in the test output
		console.info(`suggester p95: ${p95.toFixed(2)} ms`);
		expect(p95).toBeLessThan(50);
		// The requirement is the per-answer p95 above; the whole loop may take longer on a busy
		// machine (all packages' tests run in parallel in `pnpm check`).
	}, 30_000);
});
