/**
 * Text normalisation for search and category matching (docs/plan/07-catalog-and-categories.md §2.1).
 * Product names and search queries go through the SAME functions so "چینی", "cheeni" and
 * "Cheeni 1kg" can meet in the middle.
 */

const URDU_LETTER_MAP: Record<string, string> = {
	'\u064A': '\u06CC', // Arabic yeh -> Urdu yeh
	'\u0649': '\u06CC', // alef maksura -> Urdu yeh
	'\u0643': '\u06A9', // Arabic kaf -> keheh
	'\u0647': '\u06C1', // Arabic heh -> heh goal
	'\u06C3': '\u06C1', // teh marbuta goal -> heh goal
	'\u0629': '\u06C1', // teh marbuta -> heh goal
};

// Harakat (zabar, zer, pesh, tanween, shadda, sukun …), superscript alef, and tatweel.
const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const LATIN_COMBINING_MARKS = /[\u0300-\u036F]/g;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi;
// Pakistani/international phone numbers written in product names, reviews and chat (spam / off-platform
// deals / personal data). Digits may be ASCII, Urdu (U+06F0–U+06F9) or Arabic-Indic (U+0660–U+0669):
// Urdu keyboards type the Urdu ones, so `\d` alone would let those numbers through.
const DIGIT = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9]';
const PHONE_PATTERN = new RegExp(
	`(?:\\+|00|\\u06F0\\u06F0|\\u0660\\u0660)?${DIGIT}(?:${DIGIT}|[\\s-]){8,}${DIGIT}`,
	'g',
);

/** Converts Urdu (U+06F0-U+06F9) and Arabic-Indic (U+0660-U+0669) digits to ASCII 0-9. */
export function toAsciiDigits(text: string): string {
	return text
		.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
		.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Removes URLs and phone numbers. */
export function stripContactInfo(text: string): string {
	return text.replace(URL_PATTERN, ' ').replace(PHONE_PATTERN, ' ');
}

/**
 * Base normalisation: Unicode NFKC, unify Urdu letter variants, drop diacritics and accents,
 * ASCII digits, lowercase, single spaces. Keeps both scripts.
 */
export function normaliseText(input: string): string {
	let text = input.normalize('NFKC');
	text = text.replace(/[\u064A\u0649\u0643\u0647\u06C3\u0629]/g, (ch) => URDU_LETTER_MAP[ch] ?? ch);
	text = text.replace(ARABIC_DIACRITICS, '');
	text = text.normalize('NFD').replace(LATIN_COMBINING_MARKS, '').normalize('NFC');
	text = toAsciiDigits(text).toLowerCase();
	return text.replace(/\s+/g, ' ').trim();
}

/**
 * Conservative Roman-Urdu spelling fold, applied to Latin words only:
 * aa→a, ee→i, oo→u, w→v. "Cheeni", "chini" and "cheenee" all become "chini".
 */
export function foldRomanUrdu(text: string): string {
	return text.replace(/[a-z]+/g, (word) =>
		word.replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u').replace(/w/g, 'v'),
	);
}

/** Full key used for search indexes and keyword matching. */
export function searchKey(input: string): string {
	return foldRomanUrdu(normaliseText(stripContactInfo(input)))
		.replace(/[^\p{L}\p{N}\s.]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

const UNIT_ALIASES: Record<string, string> = {
	kg: 'kg',
	kgs: 'kg',
	kilo: 'kg',
	g: 'g',
	gm: 'g',
	gms: 'g',
	gram: 'g',
	grams: 'g',
	l: 'l',
	ltr: 'l',
	litre: 'l',
	liter: 'l',
	ml: 'ml',
	pc: 'pcs',
	pcs: 'pcs',
	piece: 'pcs',
	pieces: 'pcs',
	dozen: 'dozen',
	pack: 'pack',
};

export type Quantity = { value: number; unit: string };

/**
 * Pulls a quantity like "1kg", "500 ml" or "12 pcs" out of a product name.
 * Returns the name without it, so "Dalda 1kg" matches "Dalda".
 */
export function extractQuantity(input: string): { name: string; quantity: Quantity | null } {
	const text = normaliseText(input);
	const match = text.match(
		/(\d+(?:\.\d+)?)\s*(kgs?|kilo|gms?|grams?|g|ltr|litre|liter|l|ml|pcs?|pieces?|dozen|pack)\b/,
	);
	if (!match) return { name: text, quantity: null };
	const unit = UNIT_ALIASES[match[2] as string] ?? (match[2] as string);
	const name = text.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
	return { name, quantity: { value: Number(match[1]), unit } };
}
