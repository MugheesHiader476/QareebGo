/**
 * Stock switches that survive a bad signal (docs/plan/10 §4, doc 18 §2.3, D-106). Every in-stock switch goes into
 * this small queue on the phone first, so the switch flips at once and the change is kept even if the app closes.
 * It is sent as one bulk request; on "no internet" or a server hiccup it stays and is sent again when the app comes
 * back to the front, every 20 seconds while something waits, or with the next switch. The latest choice for a
 * product wins, so flipping a switch three times offline sends one change.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type SendFn = (items: { id: string; inStock: boolean }[]) => Promise<unknown>;

type StockQueueState = {
	/** productId → wanted in-stock value, not yet confirmed by the server. */
	pending: Record<string, boolean>;
	/** The last send failed for lack of signal (drives the "waiting to send" bar). */
	offline: boolean;
	/** A change the server refused (not a signal problem): shown once, then cleared. */
	refused: unknown;
	sending: boolean;
	set: (id: string, inStock: boolean) => void;
	clearRefused: () => void;
};

const MAX_PER_SEND = 100; // bulkStockBody limit

export const useStockQueue = create<StockQueueState>()(
	persist(
		(set) => ({
			pending: {},
			offline: false,
			refused: null,
			sending: false,
			set: (id, inStock) => set((s) => ({ pending: { ...s.pending, [id]: inStock } })),
			clearRefused: () => set({ refused: null }),
		}),
		{
			name: 'qg.stock-queue',
			version: 1,
			storage: createJSONStorage(() => AsyncStorage),
			partialize: (s) => ({ pending: s.pending }),
		},
	),
);

/** Kept for a later try: no internet, a timeout or a server error (5xx). */
export function isRetryable(error: unknown): boolean {
	const e = error as { isNetwork?: boolean; status?: number };
	return e?.isNetwork === true || e?.status === 0 || (e?.status ?? 0) >= 500;
}

/** Sends what waits. Returns how many changes are still waiting. */
export async function flushStockQueue(send: SendFn): Promise<number> {
	const store = useStockQueue;
	if (store.getState().sending) return Object.keys(store.getState().pending).length;
	const batch = Object.entries(store.getState().pending)
		.slice(0, MAX_PER_SEND)
		.map(([id, inStock]) => ({ id, inStock }));
	if (batch.length === 0) {
		store.setState({ offline: false });
		return 0;
	}
	store.setState({ sending: true });
	try {
		await send(batch);
		dropSent(batch);
		store.setState({ offline: false });
	} catch (error) {
		if (isRetryable(error)) store.setState({ offline: true });
		else {
			dropSent(batch); // the server will never take these (e.g. product removed): do not retry forever
			store.setState({ refused: error, offline: false });
		}
	} finally {
		store.setState({ sending: false });
	}
	const left = Object.keys(store.getState().pending).length;
	// More than one batch, or a switch flipped while sending: go on.
	if (left > 0 && !store.getState().offline && !store.getState().refused)
		return flushStockQueue(send);
	return left;
}

/** Removes sent items, unless the shopkeeper flipped the same switch again while it was on its way. */
function dropSent(batch: { id: string; inStock: boolean }[]) {
	useStockQueue.setState((s) => {
		const pending = { ...s.pending };
		for (const item of batch) if (pending[item.id] === item.inStock) delete pending[item.id];
		return { pending };
	});
}
