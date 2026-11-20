/**
 * Safety net for the alarm: while the shop owner has the app open, check for waiting orders every
 * 20 s and ring for any that have not rung yet. Covers a dropped live connection and Expo Go
 * (no pushes). Each order still rings only once (ring store).
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/api';
import { ORDER_KEYS } from '@/realtime';
import { useRing } from '@/state/ring';

export function useRingForWaitingOrders() {
	const waiting = useQuery({
		queryKey: [...ORDER_KEYS.shopList, 'ring-check'],
		queryFn: () => api.shopOrders.list('new'),
		refetchInterval: 20_000,
		refetchIntervalInBackground: false,
		staleTime: 0,
	});
	useEffect(() => {
		for (const o of waiting.data?.items ?? []) {
			if (o.status === 'PLACED') useRing.getState().ring({ orderId: o.id, orderNo: o.orderNo });
		}
	}, [waiting.data]);
}
