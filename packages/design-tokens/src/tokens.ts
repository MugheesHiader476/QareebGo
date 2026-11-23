/**
 * QareebGo design tokens — the single source for colours, type, spacing, corners and shadows.
 *
 * Source: the chosen Preline template (apps/web/app/globals.css) and the logo (packages/brand).
 * Colours, corner radii and shadows are taken from the template as-is. Text sizes are NOT:
 * the template's 8–13 px web sizes are too small for low-end phones and rural readers, so the
 * app uses a phone scale with 16 px body text (docs/plan/10-mobile-app-ux.md §1).
 * New tokens that the template does not have (mode accents, status colours) are marked "added".
 */

export const colors = {
	/** Template greens, light → dark. 600 is the main brand colour used for text and buttons. */
	brand: {
		50: '#eff8f7',
		100: '#e0f1ef',
		200: '#c5e3e0',
		300: '#9fcfca',
		400: '#6faca8',
		500: '#3f918b',
		600: '#0f766e',
		700: '#0c5e58',
		800: '#094642',
		900: '#06302d',
	},
	/** The logo's brighter green — logo artwork and big decorative areas only, never small text. */
	logo: '#16921b',
	/** Text colours from the template. */
	ink: {
		DEFAULT: '#1f2924',
		strong: '#141b17',
		muted: '#59625d',
		subtle: '#7a817c',
		inverse: '#ffffff',
	},
	/** Backgrounds and dividers from the template. */
	surface: {
		DEFAULT: '#ffffff',
		soft: '#f6f6f3',
		tint: '#e8f4f2',
		line: '#e9e9e4',
		lineStrong: '#d8d8d1',
	},
	/** The template's warm gold badges/highlights. */
	accent: {
		DEFAULT: '#b48d53',
		dark: '#7a5a2b',
		soft: '#f3e5b4',
		cream: '#fbf0dd',
	},
	/** One signature accent for all modes (D-080): modes are told apart by icon + name, not colour. */
	mode: {
		buyer: '#0f766e',
		shop: '#0f766e',
		rider: '#0f766e',
	},
	/** Added: order status chips — always shown with an icon and a word, never colour alone. */
	status: {
		pending: { fg: '#7a4b0c', bg: '#fbf0dd' },
		progress: { fg: '#1d5f9e', bg: '#e6f0fa' },
		done: { fg: '#106b33', bg: '#e9f2e1' },
		problem: { fg: '#b42318', bg: '#fdeaea' },
	},
} as const;

/** Corner rounding from the template (px). */
export const radius = {
	none: 0,
	sm: 6,
	md: 8,
	lg: 12,
	xl: 17,
	full: 9999,
} as const;

/** 4-point spacing scale (px). */
export const spacing = {
	0: 0,
	1: 4,
	2: 8,
	3: 12,
	4: 16,
	5: 20,
	6: 24,
	8: 32,
	10: 40,
	12: 48,
	14: 56,
	16: 64,
} as const;

/** Minimum touch sizes (plan 10 §1): every tappable thing ≥ 48, main buttons 56. */
export const touch = {
	min: 48,
	primary: 56,
} as const;

/** Phone text scale (px). Body is 16; nothing in the app goes below 12. */
export const fontSize = {
	xs: 12,
	sm: 14,
	base: 16,
	lg: 18,
	xl: 20,
	'2xl': 24,
	'3xl': 28,
	'4xl': 32,
} as const;

/** Line height multipliers — Urdu script needs more room than English (plan 10 §1). */
export const lineHeight = {
	en: 1.4,
	ur: 1.7,
} as const;

export const fontWeight = {
	regular: '400',
	medium: '500',
	semibold: '600',
	bold: '700',
	extrabold: '800',
} as const;

export const fontFamily = {
	/** English UI */
	en: ['Inter', 'Segoe UI', 'Arial', 'sans-serif'],
	/** Urdu UI — Naskh is lighter and faster than Nastaliq on cheap phones */
	ur: ['Noto Naskh Arabic', 'Noto Sans Arabic', 'sans-serif'],
} as const;

/** Shadows from the template. `css` for web; the rest for React Native. */
export const shadow = {
	card: {
		css: '0 8px 25px rgba(37, 59, 40, 0.06)',
		color: '#253b28',
		opacity: 0.06,
		radius: 12,
		offsetY: 8,
		elevation: 2,
	},
	raised: {
		css: '0 10px 35px rgba(24, 46, 32, 0.09)',
		color: '#182e20',
		opacity: 0.09,
		radius: 17,
		offsetY: 10,
		elevation: 4,
	},
} as const;

export const tokens = {
	colors,
	radius,
	spacing,
	touch,
	fontSize,
	lineHeight,
	fontWeight,
	fontFamily,
	shadow,
} as const;

/** Same shape as `tokens`, with any string/number values — lets tests and tools pass variants. */
export type Tokens = {
	colors: {
		brand: Record<keyof typeof colors.brand, string>;
		logo: string;
		ink: Record<keyof typeof colors.ink, string>;
		surface: Record<keyof typeof colors.surface, string>;
		accent: Record<keyof typeof colors.accent, string>;
		mode: Record<keyof typeof colors.mode, string>;
		status: Record<keyof typeof colors.status, { fg: string; bg: string }>;
	};
	radius: Record<keyof typeof radius, number>;
	spacing: Record<keyof typeof spacing, number>;
	touch: Record<keyof typeof touch, number>;
	fontSize: Record<keyof typeof fontSize, number>;
	lineHeight: Record<keyof typeof lineHeight, number>;
	fontWeight: Record<keyof typeof fontWeight, string>;
	fontFamily: Record<keyof typeof fontFamily, readonly string[]>;
	shadow: Record<
		keyof typeof shadow,
		{
			css: string;
			color: string;
			opacity: number;
			radius: number;
			offsetY: number;
			elevation: number;
		}
	>;
};
