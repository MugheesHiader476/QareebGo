/**
 * The rider's own position, live, for the map on the active job screen. Separate from the
 * background task (which sends points to the server): this only moves the marker on screen and
 * stops when the screen closes.
 */
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import type { MapPoint } from '@/components/map';

export function useMyPosition(enabled: boolean): MapPoint | null {
	const [point, setPoint] = useState<MapPoint | null>(null);
	useEffect(() => {
		if (!enabled) return;
		let sub: Location.LocationSubscription | null = null;
		let cancelled = false;
		void (async () => {
			const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
			if (!perm?.granted || cancelled) return;
			const last = await Location.getLastKnownPositionAsync().catch(() => null);
			if (last && !cancelled) setPoint({ lat: last.coords.latitude, lng: last.coords.longitude });
			sub = await Location.watchPositionAsync(
				{ accuracy: Location.Accuracy.High, timeInterval: 3_000, distanceInterval: 5 },
				(l) => setPoint({ lat: l.coords.latitude, lng: l.coords.longitude }),
			).catch(() => null);
			if (cancelled) sub?.remove();
		})();
		return () => {
			cancelled = true;
			sub?.remove();
		};
	}, [enabled]);
	return point;
}
