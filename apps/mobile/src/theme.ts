/**
 * App theme = the chosen template's design tokens (packages/design-tokens) in React Native form.
 * Styling uses React Native StyleSheet with these values (decision D-031: no NativeWind runtime
 * on low-end phones, and certain Expo Go support).
 */
import { nativeShadows, tokens } from '@qareebgo/design-tokens';
import type { Lang } from '@qareebgo/shared';

export const colors = tokens.colors;
export const space = tokens.spacing;
export const radius = tokens.radius;
export const touch = tokens.touch;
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

export type TextVariant = 'title' | 'heading' | 'body' | 'label' | 'small';

const SIZES: Record<TextVariant, number> = {
	title: 26,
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
		(variant === 'title' || variant === 'heading'
			? 'bold'
			: variant === 'label'
				? 'semibold'
				: 'regular');
	return {
		fontSize: size,
		lineHeight: Math.round(size * tokens.lineHeight[lang]),
		fontFamily: fonts[lang][w],
		// Tighter tracking on large English headings; Urdu script keeps its natural spacing.
		...(lang === 'en' && (variant === 'title' || variant === 'heading')
			? { letterSpacing: variant === 'title' ? -0.4 : -0.2 }
			: null),
	};
}
