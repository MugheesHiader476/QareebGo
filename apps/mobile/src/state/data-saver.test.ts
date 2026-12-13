import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
	default: { getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn() },
}));

const { cardPhoto, useDataSaver } = await import('./data-saver');

describe('save data (D-107)', () => {
	it('is off by default; when on, cards load the small photo when there is one', () => {
		expect(useDataSaver.getState().on).toBe(false);
		const p = { thumbUrl: 'https://cdn.test/m.webp', thumbSmallUrl: 'https://cdn.test/s.webp' };
		expect(cardPhoto(p, false)).toBe(p.thumbUrl);
		expect(cardPhoto(p, true)).toBe(p.thumbSmallUrl);
		expect(cardPhoto({ thumbUrl: p.thumbUrl, thumbSmallUrl: null }, true)).toBe(p.thumbUrl);
	});
});
