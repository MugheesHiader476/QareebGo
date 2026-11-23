import { describe, expect, it } from 'vitest';
import { contrastRatio, relativeLuminance } from './contrast';
import { nativeShadows, nativewindTheme, tailwindThemeCss } from './index';
import { flattenColors, toNativewindTheme, toTailwindThemeCss } from './outputs';
import { tokens, type Tokens } from './tokens';

const AA = 4.5;
const { colors } = tokens;

describe('readable text (WCAG AA ≥ 4.5 : 1)', () => {
	const pairs: [string, string, string][] = [
		['ink on white', colors.ink.DEFAULT, colors.surface.DEFAULT],
		['ink on soft surface', colors.ink.DEFAULT, colors.surface.soft],
		['strong ink on tint', colors.ink.strong, colors.surface.tint],
		['muted text on white', colors.ink.muted, colors.surface.DEFAULT],
		['muted text on soft surface', colors.ink.muted, colors.surface.soft],
		['brand green text on white', colors.brand[600], colors.surface.DEFAULT],
		['white text on brand button', colors.ink.inverse, colors.brand[600]],
		['white text on dark brand', colors.ink.inverse, colors.brand[700]],
		['gold text on cream badge', colors.accent.dark, colors.accent.cream],
		['buyer mode text', colors.mode.buyer, colors.surface.DEFAULT],
		['white on shop mode', colors.ink.inverse, colors.mode.shop],
		['white on rider mode', colors.ink.inverse, colors.mode.rider],
		...Object.entries(colors.status).map(
			([name, { fg, bg }]) => [`status ${name}`, fg, bg] as [string, string, string],
		),
	];

	it.each(pairs)('%s', (_label, fg, bg) => {
		expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA);
	});

	it('the logo green and subtle grey are NOT for small text (documented limits)', () => {
		expect(contrastRatio(colors.logo, colors.surface.DEFAULT)).toBeLessThan(AA);
		expect(contrastRatio(colors.ink.subtle, colors.surface.DEFAULT)).toBeLessThan(AA);
	});
});

describe('phone-friendly sizes', () => {
	it('body text is 16 and nothing is below 12', () => {
		expect(tokens.fontSize.base).toBe(16);
		expect(Math.min(...Object.values(tokens.fontSize))).toBeGreaterThanOrEqual(12);
	});
	it('touch targets are at least 48, main buttons 56', () => {
		expect(tokens.touch.min).toBeGreaterThanOrEqual(48);
		expect(tokens.touch.primary).toBe(56);
	});
	it('Urdu gets more line height than English', () => {
		expect(tokens.lineHeight.ur).toBeGreaterThanOrEqual(1.6);
		expect(tokens.lineHeight.ur).toBeGreaterThan(tokens.lineHeight.en);
	});
});

describe('outputs', () => {
	it('flattens colour groups with DEFAULT and status fg/bg', () => {
		const flat = flattenColors(colors);
		expect(flat['brand-600']).toBe('#0f766e');
		expect(flat.logo).toBe('#16921b');
		expect(flat.ink).toBe(colors.ink.DEFAULT);
		expect(flat['status-done-fg']).toBe(colors.status.done.fg);
		expect(flat['status-done-bg']).toBe(colors.status.done.bg);
	});

	it('NativeWind theme for the app', () => {
		expect(nativewindTheme.colors['brand-600']).toBe('#0f766e');
		expect(nativewindTheme.borderRadius.lg).toBe('12px');
		expect(nativewindTheme.spacing['4']).toBe('16px');
		expect(nativewindTheme.fontSize.base).toEqual(['16px', { lineHeight: '22px' }]);
		expect(nativewindTheme.fontFamily.ur[0]).toBe('Noto Naskh Arabic');
		expect(nativewindTheme.minHeight['touch-primary']).toBe('56px');
	});

	it('React Native shadows', () => {
		expect(nativeShadows.card).toEqual({
			shadowColor: '#253b28',
			shadowOpacity: 0.06,
			shadowRadius: 12,
			shadowOffset: { width: 0, height: 8 },
			elevation: 2,
		});
	});

	it('Tailwind v4 @theme CSS for the admin panel', () => {
		expect(tailwindThemeCss).toContain('@theme {');
		expect(tailwindThemeCss).toContain('--color-brand-600: #0f766e;');
		expect(tailwindThemeCss).toContain('--radius-xl: 17px;');
		expect(tailwindThemeCss).toContain('--text-base: 16px;');
		expect(tailwindThemeCss).toContain("--font-sans: Inter, 'Segoe UI', Arial, sans-serif;");
		expect(tailwindThemeCss).toContain('--shadow-card: 0 8px 25px rgba(37, 59, 40, 0.06);');
		for (const [name, value] of Object.entries(flattenColors(colors))) {
			expect(tailwindThemeCss).toContain(`--color-${name}: ${value};`);
		}
	});

	it('ONE change in tokens updates both the app theme and the admin CSS', () => {
		const changed: Tokens = {
			...tokens,
			colors: { ...tokens.colors, brand: { ...tokens.colors.brand, 600: '#0a7a3b' } },
		};
		expect(toNativewindTheme(changed).colors['brand-600']).toBe('#0a7a3b');
		expect(toTailwindThemeCss(changed)).toContain('--color-brand-600: #0a7a3b;');
	});
});

describe('contrast helpers', () => {
	it('black on white is 21:1, same colour is 1:1', () => {
		expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
		expect(contrastRatio('#188342', '#188342')).toBe(1);
		expect(relativeLuminance('#ffffff')).toBeCloseTo(1);
	});
	it('rejects non-hex colours', () => {
		expect(() => relativeLuminance('green')).toThrow(RangeError);
	});
});
