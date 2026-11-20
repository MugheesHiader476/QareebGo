/** Turn-by-turn directions in whatever map app the phone has (Google Maps, OsmAnd, …) — D-070. */
import { Linking } from 'react-native';

export type MapPoint = { lat: number; lng: number };

export function openDirections(to: MapPoint, label: string) {
	const q = `${to.lat},${to.lng}`;
	const geo = `geo:${q}?q=${q}(${encodeURIComponent(label)})`;
	void Linking.openURL(geo).catch(() =>
		Linking.openURL(
			`https://www.openstreetmap.org/directions?route=;${q}#map=16/${q.replace(',', '/')}`,
		),
	);
}
