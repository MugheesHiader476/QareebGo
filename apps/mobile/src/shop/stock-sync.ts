/** Sends the queued stock switches (D-106) while shop mode is open: on start, on return to the app, every 20 s. */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { api, queryClient } from '@/api';
import { PRODUCTS_QUERY } from './queries';
import { flushStockQueue, useStockQueue } from './stock-queue';

const RETRY_MS = 20_000;

/** Send now; refresh the product list once the server has the changes. */
export async function sendStockChanges() {
	const before = Object.keys(useStockQueue.getState().pending).length;
	const left = await flushStockQueue((items) => api.products.setStock(items));
	if (left < before) void queryClient.invalidateQueries({ queryKey: PRODUCTS_QUERY });
}

export function useStockSync() {
	const waiting = useStockQueue((s) => Object.keys(s.pending).length);
	useEffect(() => {
		void sendStockChanges();
		const sub = AppState.addEventListener('change', (state) => {
			if (state === 'active') void sendStockChanges();
		});
		return () => sub.remove();
	}, []);
	useEffect(() => {
		if (waiting === 0) return;
		const timer = setInterval(() => void sendStockChanges(), RETRY_MS);
		return () => clearInterval(timer);
	}, [waiting]);
}
