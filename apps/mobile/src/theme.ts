/**
 * App theme = the chosen template's design tokens (packages/design-tokens) in React Native form.
 * Styling uses React Native StyleSheet with these values (decision D-031: no NativeWind runtime
 * on low-end phones, and certain Expo Go support).
 */
import { nativeShadows, tokens } from '@qareebgo/design-tokens';
import type { Lang } from '@qareebgo/shared';

/**
 * App palette — Emerald & Saffron (owner-approved 2026-12, D-091; supersedes the D-090 mobile ramp).
 * Remapped here, not in packages/design-tokens, so the staff panel keeps its own look.
 * Measured pairs (WCAG): white on action #0E7A5F 5.29 · white on deep #0B4D3B 9.82 · ink on saffron
 * 7.39 · saffron on deep 4.55 (large/bold only) · success #247A4D on white 5.30, on ivory 4.99 ·
 * muted on ivory 5.30 · subtle on ivory 4.68 · control edge on ivory 3.61, on white 3.83.
 * Saffron is never text on white/ivory (2.16) — it is a fill with ink on it, or a mark.
 */
export const colors = {
	...tokens.colors,
	/** Emerald ramp: 600 = action, 800 = deep emerald. */
	brand: {
		50: '#eef7f3',
		100: '#dcefe7',
		200: '#bfe0d2',
		300: '#93c9b3',
		400: '#5fab8f',
		500: '#2f9073',
		600: '#0e7a5f',
		700: '#0c6550',
		800: '#0b4d3b',
		900: '#08372b',
	},
	ink: {
		DEFAULT: '#1a2420',
		strong: '#141c18',
		muted: '#5f6a64',
		/** Hints and placeholders (≥ 4.5 : 1 on ivory). */
		subtle: '#687270',
		inverse: '#ffffff',
	},
	surface: {
		DEFAULT: '#ffffff',
		/** Screen canvas — warm ivory. */
		soft: '#fbf8f1',
		/** Light emerald wash (selected rows, icon wells). */
		tint: '#e6f2ec',
		/** Decorative dividers only — never the only edge of a control. */
		line: '#ebe6db',
		lineStrong: '#ddd6c7',
		/** Edge of inputs and other controls (≥ 3 : 1 on white and ivory). */
		control: '#7a857f',
	},
	/** Deep emerald: header bands and the one anchor panel on a screen. */
	deep: {
		DEFAULT: '#0b4d3b',
		soft: '#0e6b52',
		/** Secondary text on deep (7.3 : 1). */
		muted: '#cfe3da',
	},
	/** Saffron: a restrained warm mark — basket count, new-order flag, the one highlight per screen. */
	saffron: {
		DEFAULT: '#e8a33d',
		/** Pale saffron surface for a highlighted note; text on it is ink or `text`. */
		soft: '#fbebcf',
		/** Saffron-family text on light backgrounds (5.05 on soft). */
		text: '#8a5a00',
		/** Ink placed on a saffron fill. */
		on: '#1a2420',
	},
	status: {
		...tokens.colors.status,
		/** Owner-set success: Open, Online, Delivered, Paid. */
		done: { fg: '#247a4d', bg: '#e8f3ec' },
	},
	mode: { buyer: '#0e7a5f', shop: '#0e7a5f', rider: '#0e7a5f' },
} as const;
export const space = tokens.spacing;
export const radius = { ...tokens.radius, control: 12, card: 14, sheet: 24 } as const;
export const touch = tokens.touch;
/** Shadows are for real overlays only (sheets, alarms) — screens are flat. */
export const shadow = nativeShadows;

/** Font family names registered in app/_layout.tsx. */
export const fonts = {
	en: { regular: 'Inter_400Regular', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' },
	ur: {
		regular: 'NotoNaskhArabic_400Regular',
		semibold: 'NotoNaskhArabic_600SemiBold',
		bold: 'NotoNaskhArabic_700Bold',
	},
} as const;

export type TextVariant = 'display' | 'title' | 'section' | 'heading' | 'body' | 'label' | 'small';

const SIZES: Record<TextVariant, number> = {
	/** Money and the one key number on a screen. */
	display: 34,
	/** Screen title. */
	title: tokens.fontSize['3xl'],
	/** Section title inside a screen. */
	section: tokens.fontSize.xl,
	heading: tokens.fontSize.lg,
	body: tokens.fontSize.base,
	label: tokens.fontSize.base,
	small: tokens.fontSize.sm,
};

/** Font size, family and line height per language — Urdu script needs taller lines. */
export function typeStyle(
	variant: TextVariant,
	lang: Lang,
	weight?: 'regular' | 'semibold' | 'bold',
) {
	const size = SIZES[variant];
	const w =
		weight ??
		(variant === 'display'
			? 'bold'
			: variant === 'title' || variant === 'section' || variant === 'heading' || variant === 'label'
				? 'semibold'
				: 'regular');
	return {
		fontSize: size,
		lineHeight: Math.round(size * tokens.lineHeight[lang]),
		fontFamily: fonts[lang][w],
		// Tighter tracking on large English headings; Urdu script keeps its natural spacing.
		...(lang === 'en' && variant !== 'body' && variant !== 'label' && variant !== 'small'
			? { letterSpacing: variant === 'display' || variant === 'title' ? -0.5 : -0.2 }
			: null),
		// Money and counts line up in columns (Inter has tabular figures).
		...(variant === 'display' ? { fontVariant: ['tabular-nums' as const] } : null),
	};
}
