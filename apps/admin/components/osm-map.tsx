'use client';
/**
 * OpenStreetMap with Leaflet (owner decision D-070 — no Google key): riders live map, a job's
 * pickup/drop and GPS trail. Leaflet is loaded once from unpkg with Subresource Integrity, so a
 * changed file is refused by the browser. The panel sends no Referer anywhere else
 * (Referrer-Policy: no-referrer); tiles get the origin only, as OSM's tile policy asks.
 */
import { useEffect, useRef, useState } from 'react';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';
const CSS_SRI = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const JS_SRI = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

export type MapMarker = { lat: number; lng: number; color: string; label: string };
export type MapPoint = { lat: number; lng: number };

type LeafletMap = {
	remove: () => void;
	fitBounds: (b: unknown, o?: unknown) => void;
	setView: (c: unknown, z: number) => void;
};
type Leaflet = {
	map: (el: HTMLElement, o?: unknown) => LeafletMap;
	tileLayer: (url: string, o?: unknown) => { addTo: (m: LeafletMap) => void };
	circleMarker: (
		c: [number, number],
		o?: unknown,
	) => { addTo: (m: LeafletMap) => { bindTooltip: (t: HTMLElement) => void } };
	polyline: (c: [number, number][], o?: unknown) => { addTo: (m: LeafletMap) => void };
};

let loading: Promise<Leaflet> | null = null;

/** Labels hold names typed by people: always plain text, never HTML (no stored XSS). */
function textNode(text: string): HTMLElement {
	const el = document.createElement('span');
	el.textContent = text;
	return el;
}
function loadLeaflet(): Promise<Leaflet> {
	const w = window as unknown as { L?: Leaflet };
	if (w.L) return Promise.resolve(w.L);
	loading ??= new Promise((resolve, reject) => {
		const css = document.createElement('link');
		css.rel = 'stylesheet';
		css.href = `${LEAFLET}/leaflet.css`;
		css.integrity = CSS_SRI;
		css.crossOrigin = '';
		document.head.appendChild(css);
		const js = document.createElement('script');
		js.src = `${LEAFLET}/leaflet.js`;
		js.integrity = JS_SRI;
		js.crossOrigin = '';
		js.onload = () => (w.L ? resolve(w.L) : reject(new Error('Leaflet missing')));
		js.onerror = () => reject(new Error('Leaflet could not load'));
		document.head.appendChild(js);
	});
	return loading;
}

export function OsmMap({
	markers,
	trail = [],
	height = 320,
}: {
	markers: MapMarker[];
	trail?: MapPoint[];
	height?: number;
}) {
	const el = useRef<HTMLDivElement>(null);
	const [failed, setFailed] = useState(false);
	const key = JSON.stringify([markers, trail]);

	useEffect(() => {
		let map: LeafletMap | null = null;
		let cancelled = false;
		loadLeaflet()
			.then((L) => {
				if (cancelled || !el.current) return;
				map = L.map(el.current, { zoomControl: true });
				L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
					maxZoom: 19,
					attribution: '© OpenStreetMap',
					referrerPolicy: 'strict-origin',
				}).addTo(map);
				const points: [number, number][] = [];
				for (const m of markers) {
					L.circleMarker([m.lat, m.lng], {
						radius: 8,
						color: '#fff',
						weight: 2,
						fillColor: m.color,
						fillOpacity: 1,
					})
						.addTo(map)
						.bindTooltip(textNode(m.label));
					points.push([m.lat, m.lng]);
				}
				if (trail.length > 1) {
					const line = trail.map((p) => [p.lat, p.lng] as [number, number]);
					L.polyline(line, { color: '#f97316', weight: 4, opacity: 0.8 }).addTo(map);
					points.push(...line);
				}
				if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 16 });
				else if (points.length === 1) map.setView(points[0], 15);
				else map.setView([31.27, 72.32], 12); // Jhang (launch district) when nothing to show
			})
			.catch(() => setFailed(true));
		return () => {
			cancelled = true;
			map?.remove();
		};
		// Rebuild only when the data really changed (the page refreshes every few seconds).
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key]);

	if (failed)
		return (
			<p className="text-sm text-ink-muted">
				The map could not load (no internet to the map servers?).
			</p>
		);
	return (
		<div
			ref={el}
			style={{ height }}
			className="z-0 w-full overflow-hidden rounded-lg border border-surface-line"
		/>
	);
}
