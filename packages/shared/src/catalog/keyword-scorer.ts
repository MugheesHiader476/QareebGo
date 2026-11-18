/**
 * Deterministic category suggester (docs/plan/07 §2.2): matches what a shopkeeper typed against
 * every leaf category's names and keywords, in English, Urdu and Roman Urdu.
 *
 *  - Text goes through `searchKey` (Urdu letter unification, Roman-Urdu spelling fold, lowercase)
 *    and the quantity is removed ("Dalda 1kg" → "dalda").
 *  - Rare words count more than common ones (IDF): "dalda" says more than "oil".
 *  - Spelling slips are tolerated two ways: trigram similarity for longer words, and a Roman-Urdu
 *    consonant "skeleton" ("biskit" = "biscuit" = bskt, "frij" = "fridge" = frj).
 *  - Built once in memory, so a suggestion takes well under a millisecond.
 */
import { extractQuantity, searchKey } from '../text/normalise';

export type ScorerCategory = {
	id: string;
	/** Category names (EN / UR / Roman): treated as strong keywords. */
	names: readonly string[];
	keywords: readonly { term: string; weight: number }[];
};

export type ScoredCategory = { categoryId: string; score: number; confidence: number };

type Term = { categoryId: string; tokens: string[]; weight: number };

export type KeywordIndex = {
	terms: Term[];
	/** token → indexes into `terms`. */
	byToken: Map<string, number[]>;
	idf: Map<string, number>;
	/** Distinct tokens with their trigrams, for fuzzy matching. */
	vocabulary: { token: string; grams: Set<string> }[];
	/** Consonant skeleton → index tokens with that skeleton. */
	skeletons: Map<string, string[]>;
};

/** Name matches count more than individual keywords. */
const NAME_WEIGHT = 3;
const MIN_FUZZY_LENGTH = 4;
const MIN_FUZZY_SIMILARITY = 0.55;
/** How much a skeleton-only match counts compared with the exact word. */
const SKELETON_SIMILARITY = 0.7;
/** Filler words that carry no category meaning. */
const STOP_WORDS = new Set([
	'ka',
	'ki',
	'ke',
	'aur',
	'and',
	'for',
	'of',
	'the',
	'with',
	'new',
	'pack',
	'packet',
	'box',
	'size',
	'big',
	'small',
	'large',
	'piece',
	'pcs',
	'set',
	'best',
	'quality',
	'original',
	'کا',
	'کی',
	'کے',
	'اور',
	// Units and counts that extractQuantity leaves behind ("1 کلو", "5 kilo", "darjan").
	'kilo',
	'kg',
	'gram',
	'litre',
	'liter',
	'ltr',
	'darjan',
	'dozen',
	'کلو',
	'کلوگرام',
	'گرام',
	'لیٹر',
	'درجن',
	'عدد',
	'پیکٹ',
	'ڈبہ',
]);

export function tokenise(text: string): string[] {
	const { name } = extractQuantity(text);
	return searchKey(name)
		.split(' ')
		.map((t) => t.replace(/^\.+|\.+$/g, ''))
		.filter((t) => t.length >= 2 && !/^\d+$/.test(t) && !STOP_WORDS.has(t));
}

/**
 * Roman-Urdu "sounds like" key: spellings of the same word usually share their consonants.
 * Only for Latin words of 3+ letters; returns null when too little is left to compare.
 */
export function consonantSkeleton(token: string): string | null {
	if (!/^[a-z]{3,}$/.test(token)) return null;
	const folded = token
		.replace(/dg/g, 'j')
		.replace(/ck/g, 'k')
		.replace(/[cq]/g, 'k')
		.replace(/ph/g, 'f')
		.replace(/w/g, 'v')
		.replace(/([bcdgjkpst])h/g, '$1');
	const skeleton = (folded[0] + folded.slice(1).replace(/[aeiouy]/g, '')).replace(/(.)\1+/g, '$1');
	return skeleton.length >= 2 ? skeleton : null;
}

function trigrams(token: string): Set<string> {
	const padded = ` ${token} `;
	const grams = new Set<string>();
	for (let i = 0; i < padded.length - 2; i += 1) grams.add(padded.slice(i, i + 3));
	return grams;
}

function similarity(a: Set<string>, b: Set<string>): number {
	let shared = 0;
	for (const g of a) if (b.has(g)) shared += 1;
	return shared / (a.size + b.size - shared);
}

export function buildKeywordIndex(categories: readonly ScorerCategory[]): KeywordIndex {
	const terms: Term[] = [];
	for (const category of categories) {
		const seen = new Set<string>();
		const add = (text: string, weight: number) => {
			const tokens = tokenise(text);
			const key = tokens.join(' ');
			if (!tokens.length || seen.has(key)) return;
			seen.add(key);
			terms.push({ categoryId: category.id, tokens, weight });
		};
		for (const n of category.names) add(n, NAME_WEIGHT);
		for (const k of category.keywords) add(k.term, k.weight);
	}
	const byToken = new Map<string, number[]>();
	const categoriesWithToken = new Map<string, Set<string>>();
	terms.forEach((term, i) => {
		for (const token of new Set(term.tokens)) {
			byToken.set(token, [...(byToken.get(token) ?? []), i]);
			const set = categoriesWithToken.get(token) ?? new Set<string>();
			set.add(term.categoryId);
			categoriesWithToken.set(token, set);
		}
	});
	const total = Math.max(categories.length, 1);
	const idf = new Map<string, number>();
	for (const [token, set] of categoriesWithToken) idf.set(token, Math.log(1 + total / set.size));
	const vocabulary = [...byToken.keys()].map((token) => ({ token, grams: trigrams(token) }));
	const skeletons = new Map<string, string[]>();
	for (const token of byToken.keys()) {
		const key = consonantSkeleton(token);
		if (key) skeletons.set(key, [...(skeletons.get(key) ?? []), token]);
	}
	return { terms, byToken, idf, vocabulary, skeletons };
}

/** Index tokens that a query token could mean, with how close they are (1 = same word). */
function matchesFor(index: KeywordIndex, token: string): Map<string, number> {
	const found = new Map<string, number>();
	if (index.byToken.has(token)) found.set(token, 1);
	const skeleton = consonantSkeleton(token);
	for (const similar of (skeleton && index.skeletons.get(skeleton)) || []) {
		if (similar !== token)
			found.set(similar, Math.max(found.get(similar) ?? 0, SKELETON_SIMILARITY));
	}
	if (token.length < MIN_FUZZY_LENGTH) return found;
	const grams = trigrams(token);
	for (const entry of index.vocabulary) {
		if (entry.token === token || entry.token.length < MIN_FUZZY_LENGTH) continue;
		let sim = similarity(grams, entry.grams);
		// Prefix typing ("shamp", "detergen") counts as close.
		if (
			sim < MIN_FUZZY_SIMILARITY &&
			(entry.token.startsWith(token) || token.startsWith(entry.token))
		)
			sim = 0.7;
		if (sim >= MIN_FUZZY_SIMILARITY)
			found.set(entry.token, Math.max(found.get(entry.token) ?? 0, sim));
	}
	return found;
}

/** Best categories for the text, highest first. Empty when nothing matches. */
export function scoreText(index: KeywordIndex, text: string, limit = 3): ScoredCategory[] {
	const queryTokens = [...new Set(tokenise(text))];
	if (!queryTokens.length) return [];

	// For each index token: the best similarity to any query token. Also how well each query
	// token was recognised at all (unknown words lower the confidence, so the AI gets asked).
	const tokenSim = new Map<string, number>();
	const maxIdf = Math.log(1 + Math.max(index.terms.length, 1));
	let queryWeight = 0;
	let recognised = 0;
	for (const q of queryTokens) {
		const weight = index.idf.get(q) ?? maxIdf;
		let best = 0;
		for (const [token, sim] of matchesFor(index, q)) {
			tokenSim.set(token, Math.max(tokenSim.get(token) ?? 0, sim));
			best = Math.max(best, sim);
		}
		queryWeight += weight;
		recognised += weight * best;
	}
	const coverage = queryWeight ? recognised / queryWeight : 0;

	const termScores = new Map<string, number[]>();
	const candidates = new Set<number>();
	for (const token of tokenSim.keys())
		for (const i of index.byToken.get(token) ?? []) candidates.add(i);
	for (const i of candidates) {
		const term = index.terms[i] as Term;
		let matched = 0;
		let possible = 0;
		for (const token of term.tokens) {
			const weight = index.idf.get(token) ?? 1;
			possible += weight;
			matched += (tokenSim.get(token) ?? 0) * weight;
		}
		const termCoverage = matched / possible;
		// A phrase must be mostly present ("cooking oil" needs more than just "oil").
		if (term.tokens.length > 1 && termCoverage < 0.6) continue;
		const score = term.weight * termCoverage * matched;
		termScores.set(term.categoryId, [...(termScores.get(term.categoryId) ?? []), score]);
	}

	const ranked = [...termScores.entries()]
		.map(([categoryId, scores]) => {
			const [best = 0, second = 0] = scores.sort((a, b) => b - a);
			return { categoryId, score: best + 0.25 * second };
		})
		.sort((a, b) => b.score - a.score || a.categoryId.localeCompare(b.categoryId))
		.slice(0, limit);
	// Confidence = strength of the best match × how much of the text was recognised.
	return ranked.map((r) => ({
		...r,
		confidence: Math.round((r.score / (r.score + 4)) * coverage * 100) / 100,
	}));
}
