/**
 * Text normalisation for search and category matching (docs/plan/07-catalog-and-categories.md §2.1).
 * Product names and search queries go through the SAME functions so "چینی", "cheeni" and
 * "Cheeni 1kg" can meet in the middle.
 */

const URDU_LETTER_MAP: Record<string, string> = {
	ي: 'ی', // Arabic yeh ي → Farsi/Urdu yeh ی
	ى: 'ی', // alef maksura ى → ی
	ك: 'ک', // Arabic kaf ك → keheh ک
	ه: 'ہ', // Arabic heh ه → heh goal ہ
	ۃ: 'ہ', // teh marbuta goal ۃ → ہ
	ة: 'ہ', // teh marbuta ة → ہ
};

// Harakat (zabar, zer, pesh, tanween, shadda, sukun …), superscript alef, and tatweel.
const ARABIC_DIACRITICS = /[ً-ٰٟۖ-ۭـ]/g;
const LATIN_COMBINING_MARKS = /[̀-ͯ]/g;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi;
// Pakistani/international phone numbers written in product names (spam / off-platform deals).
const PHONE_PATTERN = /(?:\+|00)?\d[\d\s-]{8,}\d/g;

/** Converts Urdu (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII 0-9. */
export function toAsciiDigits(text: string): string {
	return text
		.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
		.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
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
	text = text.replace(/[يىكهۃة]/g, (ch) => URDU_LETTER_MAP[ch] ?? ch);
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
