/** New-order alarm state: which orders are ringing on the shop phone right now. */
import { create } from 'zustand';

/** autoAccepted: already accepted for the shop (D-095) — the alarm says "start packing". */
export type Ringing = { orderId: string; orderNo: string; autoAccepted?: boolean };

type RingState = {
	ringing: Ringing[];
	/** Orders that already rang (socket, push or poll) — each order rings once, so "Silence" sticks. */
	rung: Set<string>;
	ring: (order: Ringing) => void;
	/** Stop ringing for one order (opened / answered) or all (dismissed). */
	stop: (orderId?: string) => void;
};

export const useRing = create<RingState>((set, get) => ({
	ringing: [],
	rung: new Set(),
	ring(order) {
		const { rung, ringing } = get();
		if (rung.has(order.orderId)) return;
		set({ rung: new Set(rung).add(order.orderId), ringing: [...ringing, order] });
	},
	stop(orderId) {
		set({ ringing: orderId ? get().ringing.filter((r) => r.orderId !== orderId) : [] });
	},
}));
