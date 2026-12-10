import { describe, expect, it } from 'vitest';
import { en } from './en';
import { ur } from './ur';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
	return Object.entries(tree).reduce<Record<string, string>>((acc, [key, value]) => {
		const path = prefix ? `${prefix}.${key}` : key;
		return typeof value === 'string'
			? { ...acc, [path]: value }
			: { ...acc, ...flatten(value, path) };
	}, {});
}

const placeholders = (text: string) =>
	[...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
	const enFlat = flatten(en);
	const urFlat = flatten(ur as unknown as Tree);

	it('Urdu and English have exactly the same keys', () => {
		expect(Object.keys(urFlat).sort()).toEqual(Object.keys(enFlat).sort());
	});

	it('no text is empty', () => {
		for (const [key, value] of [...Object.entries(enFlat), ...Object.entries(urFlat)]) {
			expect(value.trim(), key).not.toBe('');
		}
	});

	it('both languages use the same {{placeholders}}', () => {
		for (const key of Object.keys(enFlat)) {
			expect(placeholders(urFlat[key] ?? ''), key).toEqual(placeholders(enFlat[key] ?? ''));
		}
	});

	it('Urdu texts are really written in Urdu script', () => {
		const latinOnly = Object.entries(urFlat).filter(([, v]) => !/[؀-ۿ]/.test(v));
		// Numbers-only examples such as the phone placeholder are allowed.
		expect(latinOnly.map(([k]) => k).sort()).toEqual([
			'auth.phonePlaceholder',
			'forgot.codePlaceholder',
		]);
	});

	it('every API error code the app may show has a message', () => {
		for (const code of [
			'NETWORK_ERROR',
			'INVALID_CREDENTIALS',
			'LOGIN_LOCKED',
			'PHONE_TAKEN',
			'PASSWORD_WEAK',
			'RESET_CODE_INVALID',
			'ACCOUNT_TYPE_MISMATCH',
			'RATE_LIMITED',
			'ACCOUNT_BLOCKED',
			'OUTSIDE_SERVICE_AREA',
			'UPGRADE_REQUIRED',
		]) {
			expect(enFlat[`errors.${code}`], code).toBeTruthy();
		}
	});
});

describe('counted words (F4: no "1 items")', () => {
	const make = async (lng: 'en' | 'ur') => {
		const { createInstance } = await import('i18next');
		const i = createInstance();
		await i.init({ lng, resources: { en: { translation: en }, ur: { translation: ur } } });
		return i;
	};

	it('English uses the singular for one and the plural otherwise', async () => {
		const i = await make('en');
		expect(i.t('orders.items', { count: 1 })).toBe('1 item');
		expect(i.t('orders.items', { count: 2 })).toBe('2 items');
		expect(i.t('basket.items', { count: 1 })).toBe('1 item');
		expect(i.t('rider.jobsCount', { count: 1 })).toBe('1 job');
		expect(i.t('products.count', { count: 1 })).toBe('1 product');
	});

	it('Urdu uses چیز for one item and اشیاء for more', async () => {
		const i = await make('ur');
		expect(i.t('orders.items', { count: 1 })).toBe('1 چیز');
		expect(i.t('orders.items', { count: 3 })).toBe('3 اشیاء');
	});
});
