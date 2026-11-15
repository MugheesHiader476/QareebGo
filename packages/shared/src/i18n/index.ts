/**
 * Language basics. Every user-facing text exists in Urdu and English (CLAUDE.md rule 7).
 * The app's full string catalogue lives in apps/mobile (task 1.10); this module holds the shared shape.
 */
import type { Lang } from '../enums';

export const SUPPORTED_LANGS = ['ur', 'en'] as const satisfies readonly Lang[];
export const DEFAULT_LANG: Lang = 'ur';

/** A text stored in both languages (e.g. category names, notification templates). */
export type LocalizedText = Record<Lang, string>;

export const isRtl = (lang: Lang): boolean => lang === 'ur';

/** Picks the text for `lang`, falling back to the other language if one is empty. */
export function localize(text: LocalizedText, lang: Lang): string {
	return text[lang] || text[lang === 'ur' ? 'en' : 'ur'];
}

/** Fills `{{name}}` placeholders, e.g. notification templates. Unknown placeholders stay visible. */
export function interpolate(template: string, values: Record<string, string | number>): string {
	return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) =>
		key in values ? String(values[key]) : whole,
	);
}
