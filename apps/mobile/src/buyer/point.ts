/** The buyer's delivery point: their default saved address (browsing and checkout use it). */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';

export const ADDRESSES_QUERY = ['addresses'] as const;

export function useDeliveryAddress() {
	const addresses = useQuery({ queryKey: ADDRESSES_QUERY, queryFn: () => api.addresses.list() });
	const address = addresses.data?.find((a) => a.isDefault) ?? addresses.data?.[0] ?? null;
	return {
		address,
		isPending: addresses.isPending,
		error: addresses.error,
		refetch: addresses.refetch,
	};
}

/** "1.2 km" / "350 m" — digits stay Western (docs/plan/10 §1). */
export function formatDistance(m: number): string {
	return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(50, Math.round(m / 50) * 50)} m`;
}
