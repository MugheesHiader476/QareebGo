'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { products } from '@/lib/products';

type BasketContextValue = {
	quantities: Record<string, number>;
	changeQuantity: (id: string, amount: number) => void;
	count: number;
	total: number;
	city: string;
	setCity: (city: string) => void;
};

const BasketContext = createContext<BasketContextValue | null>(null);

export function BasketProvider({ children }: { children: ReactNode }) {
	const [quantities, setQuantities] = useState<Record<string, number>>({});
	const [city, setCity] = useState('Lahore');

	function changeQuantity(id: string, amount: number) {
		if (!products.some((product) => product.id === id)) return;
		setQuantities((current) => ({
			...current,
			[id]: Math.max(0, Math.min(99, (current[id] ?? 0) + amount)),
		}));
	}

	const count = Object.values(quantities).reduce(
		(sum, quantity) => sum + quantity,
		0,
	);
	const total = products.reduce(
		(sum, product) => sum + product.price * (quantities[product.id] ?? 0),
		0,
	);

	return (
		<BasketContext.Provider
			value={{ quantities, changeQuantity, count, total, city, setCity }}>
			{children}
		</BasketContext.Provider>
	);
}

export function useBasket() {
	const context = useContext(BasketContext);
	if (!context) throw new Error('useBasket must be used inside BasketProvider');
	return context;
}
