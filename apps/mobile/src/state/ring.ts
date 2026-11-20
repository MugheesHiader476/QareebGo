/** New-order alarm state: which orders are ringing on the shop phone right now. */
import { create } from 'zustand';

export type Ringing = { orderId: string; orderNo: string };

type RingState = {
	ringing: Ringing[];
	ring: (order: Ringing) => void;
	/** Stop ringing for one order (opened / answered) or all (dismissed). */
	stop: (orderId?: string) => void;
};

export const useRing = create<RingState>((set, get) => ({
	ringing: [],
	ring(order) {
		if (get().ringing.some((r) => r.orderId === order.orderId)) return;
		set({ ringing: [...get().ringing, order] });
	},
	stop(orderId) {
		set({ ringing: orderId ? get().ringing.filter((r) => r.orderId !== orderId) : [] });
	},
}));
