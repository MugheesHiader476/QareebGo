/**
 * Road route from the rider to the next stop (D-086) via an OSRM-compatible service
 * (EXPO_PUBLIC_ROUTING_URL, e.g. a self-hosted OSRM). Asks again only when the rider moved more
 * than 150 m or the stop changed. Not set / no answer → null (the map draws a straight line).
 */
import { haversineMeters } from '@qareebgo/shared';
import { useEffect, useRef, useState } from 'react';
import type { MapPoint } from '@/components/map';

const ROUTING_URL = (process.env.EXPO_PUBLIC_ROUTING_URL ?? '').replace(/\/$/, '');
const MOVE_M = 150;

export type Route = { points: MapPoint[]; distanceM: number; durationS: number };

type OsrmAnswer = {
	code?: string;
	routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
};

export function useRoute(from: MapPoint | null, to: MapPoint | null): Route | null {
	const [route, setRoute] = useState<Route | null>(null);
	const asked = useRef<{ from: MapPoint; toKey: string } | null>(null);
	const toKey = to ? `${to.lat.toFixed(5)},${to.lng.toFixed(5)}` : '';

	useEffect(() => {
		if (!ROUTING_URL || !from || !to) return;
		const last = asked.current;
		if (last && last.toKey === toKey && haversineMeters(last.from, from) < MOVE_M) return;
		asked.current = { from, toKey };
		if (last && last.toKey !== toKey) setRoute(null);
		const controller = new AbortController();
		const url = `${ROUTING_URL}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
		fetch(url, { signal: controller.signal })
			.then((r) => (r.ok ? (r.json() as Promise<OsrmAnswer>) : null))
			.then((a) => {
				const best = a?.code === 'Ok' ? a.routes?.[0] : undefined;
				if (!best) return;
				setRoute({
					points: best.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
					distanceM: Math.round(best.distance),
					durationS: Math.round(best.duration),
				});
			})
			.catch(() => undefined);
		return () => controller.abort();
	}, [from, to, toKey]);

	return ROUTING_URL ? route : null;
}
