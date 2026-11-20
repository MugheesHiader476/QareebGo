/**
 * Live updates (task 3.7): one Socket.IO connection to `/rt` while logged in. Events are only
 * hints — the app refetches the order from the API, so a missed event costs nothing but a delay.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { api, API_URL, queryClient } from '@/api';
import { useRing } from '@/state/ring';
import { tokenStore, useSession } from '@/state/session';

/** Query keys that order events make stale. */
export const ORDER_KEYS = {
	buyerList: ['orders'] as const,
	order: (id: string) => ['order', id] as const,
	shopList: ['shop-orders'] as const,
	shopOrder: (id: string) => ['shop-order', id] as const,
	inbox: ['notifications'] as const,
};

type Hint = { orderId?: string };

export function invalidateOrder(orderId?: string) {
	void queryClient.invalidateQueries({ queryKey: ORDER_KEYS.buyerList });
	void queryClient.invalidateQueries({ queryKey: ORDER_KEYS.shopList });
	void queryClient.invalidateQueries({ queryKey: ORDER_KEYS.inbox });
	if (orderId) {
		void queryClient.invalidateQueries({ queryKey: ORDER_KEYS.order(orderId) });
		void queryClient.invalidateQueries({ queryKey: ORDER_KEYS.shopOrder(orderId) });
	}
}

/** Mount once (root layout). Connects when logged in, pauses in the background. */
export function useRealtime() {
	const loggedIn = useSession((s) => s.loggedIn);

	useEffect(() => {
		if (!loggedIn) return undefined;
		let socket: Socket | null = null;
		let cancelled = false;
		let retry = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;

		const connect = async () => {
			const origin = new URL(API_URL).origin;
			socket = io(`${origin}/rt`, {
				transports: ['websocket'],
				// Read the newest access token on every (re)connect; the API client refreshes it.
				auth: (cb) => {
					void tokenStore.get().then((t) => cb({ token: t?.accessToken ?? '' }));
				},
				reconnectionDelay: 2000,
				reconnectionDelayMax: 30_000,
			});
			socket.on('order.updated', (p: Hint) => invalidateOrder(p.orderId));
			socket.on('order.new', (p: Hint & { orderNo?: string }) => {
				invalidateOrder(p.orderId);
				if (p.orderId) useRing.getState().ring({ orderId: p.orderId, orderNo: p.orderNo ?? '' });
			});
			// Coming back online: catch up on anything missed while disconnected.
			socket.on('connect', () => {
				retry = 0;
				invalidateOrder();
			});
			// The server refuses an expired login token and socket.io then stops retrying by itself.
			// One authenticated API call refreshes the token; then reconnect with growing pauses.
			socket.on('connect_error', () => {
				if (!socket || socket.active || cancelled) return;
				const delay = Math.min(30_000, 2000 * 2 ** retry++);
				timer = setTimeout(() => {
					void api.me
						.get()
						.catch(() => undefined)
						.finally(() => {
							if (!cancelled && useSession.getState().loggedIn) socket?.connect();
						});
				}, delay);
			});
			if (cancelled) socket.close();
		};
		void connect();

		const sub = AppState.addEventListener('change', (state) => {
			if (!socket) return;
			if (state === 'active' && !socket.connected) socket.connect();
			if (state === 'background') socket.disconnect();
		});

		return () => {
			cancelled = true;
			clearTimeout(timer);
			sub.remove();
			socket?.close();
		};
	}, [loggedIn]);
}
