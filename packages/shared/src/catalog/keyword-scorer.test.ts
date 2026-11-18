import { describe, expect, it } from 'vitest';
import { buildKeywordIndex, consonantSkeleton, scoreText, tokenise } from './keyword-scorer';

const index = buildKeywordIndex([
	{
		id: 'cooking-oil',
		names: ['Cooking oil', 'کوکنگ آئل'],
		keywords: [
			{ term: 'dalda oil', weight: 2 },
			{ term: 'canola oil', weight: 2 },
			{ term: 'tel', weight: 2 },
		],
	},
	{
		id: 'hair-oil',
		names: ['Hair oil'],
		keywords: [
			{ term: 'coconut oil', weight: 2 },
			{ term: 'amla oil', weight: 2 },
		],
	},
	{
		id: 'sugar',
		names: ['Sugar', 'چینی', 'Cheeni'],
		keywords: [{ term: 'gur', weight: 2 }],
	},
	{
		id: 'biscuits',
		names: ['Biscuits'],
		keywords: [
			{ term: 'biscuit', weight: 2 },
			{ term: 'biscuit', weight: 2 },
		],
	},
	{ id: 'fridge', names: ['Refrigerator'], keywords: [{ term: 'fridge', weight: 2 }] },
	{ id: 'detergent', names: ['Detergent'], keywords: [{ term: 'washing powder', weight: 2 }] },
]);

const top = (text: string) => scoreText(index, text).map((s) => s.categoryId);

describe('keyword scorer', () => {
	it('drops quantities, numbers and filler words before matching', () => {
		expect(tokenise('Dalda Oil 1 litre pack of 2')).toEqual(['dalda', 'oil']);
		expect(tokenise('چینی کا تھیلا')).toEqual(['چینی', 'تھیلا']);
		expect(tokenise('  ')).toEqual([]);
	});

	it('matches English, Urdu and Roman-Urdu spellings of the same thing', () => {
		expect(top('Cheeni 5kg')[0]).toBe('sugar');
		expect(top('chini')[0]).toBe('sugar');
		expect(top('چینی')[0]).toBe('sugar');
		expect(top('کوکنگ آئل')[0]).toBe('cooking-oil');
	});

	it('a rare word (brand) outweighs a common one ("oil" is in both oil categories)', () => {
		expect(top('Dalda oil')[0]).toBe('cooking-oil');
		expect(top('amla oil 200ml')[0]).toBe('hair-oil');
	});

	it('a phrase needs most of its words: "washing" alone is not "washing powder"', () => {
		expect(top('washing powder')[0]).toBe('detergent');
		expect(top('powder')).not.toContain('detergent');
	});

	it('tolerates spelling slips: trigram for long words, consonant skeleton for short ones', () => {
		expect(top('biscuitz')[0]).toBe('biscuits');
		expect(top('biskit')[0]).toBe('biscuits');
		expect(top('frij')[0]).toBe('fridge');
		expect(top('refrigerat')[0]).toBe('fridge');
	});

	it('returns nothing for text that matches no category, and at most `limit` results', () => {
		expect(scoreText(index, 'zzzz qqqq')).toEqual([]);
		expect(scoreText(index, '1 kg')).toEqual([]);
		expect(scoreText(index, 'dalda amla oil')).toHaveLength(2);
		expect(scoreText(index, 'dalda amla oil', 1)).toHaveLength(1);
		expect(scoreText(index, 'oil')).toEqual([]); // too vague on its own
	});

	it('confidence grows with the score and stays between 0 and 1', () => {
		const [strong] = scoreText(index, 'dalda canola cooking oil');
		const [weak] = scoreText(index, 'tel');
		expect(strong?.confidence).toBeGreaterThan(weak?.confidence ?? 1);
		expect(strong?.confidence).toBeLessThan(1);
		expect(weak?.confidence).toBeGreaterThan(0);
	});

	it('consonant skeletons ignore vowels and common spelling swaps', () => {
		expect(consonantSkeleton('biscuit')).toBe(consonantSkeleton('biskit'));
		expect(consonantSkeleton('chawal')).toBe(consonantSkeleton('chawl'));
		expect(consonantSkeleton('fridge')).toBe('frj');
		expect(consonantSkeleton('ab')).toBeNull();
		expect(consonantSkeleton('چینی')).toBeNull();
		expect(consonantSkeleton('aaa')).toBeNull();
	});

	it('an empty index suggests nothing', () => {
		expect(scoreText(buildKeywordIndex([]), 'sugar')).toEqual([]);
	});
});

describe('keyword scorer confidence', () => {
	it('unknown words in the text lower the confidence (so the AI is asked)', () => {
		const [known] = scoreText(index, 'dalda oil');
		const [mixed] = scoreText(index, 'zzqx gizmo dalda oil');
		expect(mixed?.categoryId).toBe('cooking-oil');
		expect(mixed?.confidence).toBeLessThan((known?.confidence ?? 0) / 2);
	});
});
