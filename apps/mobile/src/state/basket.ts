/**
 * The buyer's basket (docs/plan/10 §3.2): one shop at a time, kept on the phone between app
 * starts. Prices here are only for display — the server re-prices everything at checkout.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MAX_LINE_QUANTITY, MAX_ORDER_LINES } from '@qareebgo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type BasketLine = {
	productId: string;
	name: string;
	nameUr: string | null;
	unitLabel: string | null;
	pricePaisa: number;
	thumbUrl: string | null;
	quantity: number;
};

export type BasketShop = { id: string; name: string; nameUr: string | null };

/** What the screens pass in when the buyer taps "Add". */
export type BasketProduct = Omit<BasketLine, 'quantity'> & { shop: BasketShop };

type BasketState = {
	shop: BasketShop | null;
	lines: BasketLine[];
	/** A product waiting for the buyer's answer to "start a new basket?" (not saved). */
	pending: { product: BasketProduct; quantity: number } | null;
	/**
	 * Set the quantity of a product (0 removes it). Returns 'other-shop' without changing anything
	 * when the basket holds another shop's items — the screen then asks "start a new basket?".
	 */
	setQuantity: (product: BasketProduct, quantity: number) => 'ok' | 'other-shop' | 'full';
	/** Empty the basket and add this product (after the buyer agreed to change shop). */
	replaceWith: (product: BasketProduct, quantity: number) => void;
	clear: () => void;
	/** Put a whole earlier basket back ("Shop again"), replacing what is there. */
	refill: (shop: BasketShop, lines: BasketLine[]) => void;
	/** Answer to "start a new basket?": true replaces the basket, false keeps it. */
	resolvePending: (replace: boolean) => void;
};

export const useBasket = create<BasketState>()(
	persist(
		(set, get) => ({
			shop: null,
			lines: [],
			pending: null,

			setQuantity(product, quantity) {
				const { shop, lines } = get();
				if (shop && shop.id !== product.shop.id && lines.length > 0) {
					if (quantity > 0) set({ pending: { product, quantity } });
					return 'other-shop';
				}
				const qty = Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.floor(quantity)));
				const exists = lines.some((l) => l.productId === product.productId);
				if (!exists && qty > 0 && lines.length >= MAX_ORDER_LINES) return 'full';
				const { shop: productShop, ...line } = product;
				const next = exists
					? lines
							.map((l) =>
								l.productId === product.productId ? { ...l, ...line, quantity: qty } : l,
							)
							.filter((l) => l.quantity > 0)
					: qty > 0
						? [...lines, { ...line, quantity: qty }]
						: lines;
				set({ lines: next, shop: next.length > 0 ? productShop : null });
				return 'ok';
			},

			replaceWith(product, quantity) {
				const { shop, ...line } = product;
				set({
					shop,
					lines: [{ ...line, quantity: Math.max(1, Math.min(MAX_LINE_QUANTITY, quantity)) }],
				});
			},

			clear: () => set({ shop: null, lines: [] }),

			refill(shop, lines) {
				const next = lines
					.slice(0, MAX_ORDER_LINES)
					.map((l) => ({ ...l, quantity: Math.max(1, Math.min(MAX_LINE_QUANTITY, l.quantity)) }));
				set({ shop: next.length > 0 ? shop : null, lines: next, pending: null });
			},

			resolvePending(replace) {
				const pending = get().pending;
				set({ pending: null });
				if (replace && pending) get().replaceWith(pending.product, pending.quantity);
			},
		}),
		{
			name: 'qg.basket',
			version: 1,
			storage: createJSONStorage(() => AsyncStorage),
			partialize: (s) => ({ shop: s.shop, lines: s.lines }),
		},
	),
);

/** Quantity of one product in the basket (0 when absent). */
export const useBasketQuantity = (productId: string) =>
	useBasket((s) => s.lines.find((l) => l.productId === productId)?.quantity ?? 0);

/** Items count and display subtotal (paisa) for the basket badge / bar. */
export function basketSummary(lines: BasketLine[]) {
	return {
		count: lines.reduce((n, l) => n + l.quantity, 0),
		subtotalPaisa: lines.reduce((n, l) => n + l.pricePaisa * l.quantity, 0),
	};
}
