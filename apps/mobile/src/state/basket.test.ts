import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => {
	const store = new Map<string, string>();
	return {
		default: {
			getItem: async (k: string) => store.get(k) ?? null,
			setItem: async (k: string, v: string) => void store.set(k, v),
			removeItem: async (k: string) => void store.delete(k),
		},
	};
});

const { basketSummary, useBasket } = await import('./basket');

const shopA = { id: '00000000-0000-4000-8000-00000000000a', name: 'Shop A', nameUr: null };
const shopB = { id: '00000000-0000-4000-8000-00000000000b', name: 'Shop B', nameUr: null };
const product = (n: number, shop = shopA) => ({
	productId: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
	name: `Item ${n}`,
	nameUr: null,
	unitLabel: '1 kg',
	pricePaisa: 10_000 * n,
	thumbUrl: null,
	shop,
});

describe('basket', () => {
	beforeEach(() => useBasket.setState({ shop: null, lines: [], pending: null }));

	it('adds, changes and removes items from one shop', () => {
		const b = useBasket.getState();
		expect(b.setQuantity(product(1), 2)).toBe('ok');
		expect(useBasket.getState().setQuantity(product(2), 1)).toBe('ok');
		expect(basketSummary(useBasket.getState().lines)).toEqual({ count: 3, subtotalPaisa: 40_000 });
		useBasket.getState().setQuantity(product(1), 0);
		expect(useBasket.getState().lines.map((l) => l.name)).toEqual(['Item 2']);
		useBasket.getState().setQuantity(product(2), 0);
		expect(useBasket.getState().shop).toBeNull();
	});

	it('caps quantity at 99 and ignores negatives', () => {
		useBasket.getState().setQuantity(product(1), 500);
		expect(useBasket.getState().lines[0]?.quantity).toBe(99);
		useBasket.getState().setQuantity(product(1), -3);
		expect(useBasket.getState().lines).toEqual([]);
	});

	it('another shop asks first; "yes" starts a new basket, "no" keeps the old one', () => {
		useBasket.getState().setQuantity(product(1), 1);
		expect(useBasket.getState().setQuantity(product(2, shopB), 1)).toBe('other-shop');
		expect(useBasket.getState().pending?.product.shop.id).toBe(shopB.id);
		useBasket.getState().resolvePending(false);
		expect(useBasket.getState().shop?.id).toBe(shopA.id);

		useBasket.getState().setQuantity(product(2, shopB), 3);
		useBasket.getState().resolvePending(true);
		expect(useBasket.getState().shop?.id).toBe(shopB.id);
		expect(useBasket.getState().lines).toMatchObject([{ name: 'Item 2', quantity: 3 }]);
		expect(useBasket.getState().pending).toBeNull();
	});

	it('refuses a 51st different item', () => {
		for (let i = 1; i <= 50; i++) useBasket.getState().setQuantity(product(i), 1);
		expect(useBasket.getState().setQuantity(product(51), 1)).toBe('full');
		expect(useBasket.getState().lines).toHaveLength(50);
	});

	it('shop again puts a whole earlier basket back, replacing what was there', () => {
		useBasket.getState().setQuantity(product(1), 2);
		const { shop: _shop, ...line } = product(7, shopB);
		useBasket.getState().refill(shopB, [{ ...line, quantity: 150 }]);
		expect(useBasket.getState().shop?.id).toBe(shopB.id);
		expect(useBasket.getState().lines).toMatchObject([{ name: 'Item 7', quantity: 99 }]);
		useBasket.getState().refill(shopA, []);
		expect(useBasket.getState().shop).toBeNull();
	});
});
