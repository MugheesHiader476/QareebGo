/**
 * Small live map on OpenStreetMap (owner decision D-070: no Google Maps key). Leaflet runs in a
 * WebView; the rider marker moves through postMessage without reloading the page (saves data).
 * Used by the buyer (after pickup) and the shop (rider on the way) — docs/plan/08 §5.
 *
 * Tiles: OpenStreetMap's public servers, with attribution, for the pilot. Before wide launch move
 * to a paid / self-hosted tile service (OSM tile usage policy) — only TILE_URL changes.
 */
import { type ComponentType, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, TurboModuleRegistry, View } from 'react-native';
import type {
	AndroidWebViewProps,
	ShouldStartLoadRequest,
} from 'react-native-webview/lib/WebViewTypes';
import { useLang } from '@/i18n';
import { colors, radius } from '@/theme';
import { AppText } from './ui';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';
/** OSM's tile policy asks apps to identify themselves (Referer + User-Agent). */
const PAGE_BASE = 'https://app.qareebgo.pk/map';
const USER_AGENT = 'QareebGo-Android (+https://qareebgo.pk)';

export type MapPoint = { lat: number; lng: number };

/**
 * react-native-webview throws on import when the app build has no native WebView (an APK built
 * before M4): load it only when present, else show "map not available". Its cross-platform prop
 * type collapses to `never` under React 19 types; QareebGo is Android-only, so use those props.
 */
type WebViewHandle = { postMessage: (data: string) => void };
type WebViewComponent = ComponentType<AndroidWebViewProps & { ref?: Ref<WebViewHandle> }>;
const WebView: WebViewComponent | null = TurboModuleRegistry.get('RNCWebViewModule')
	? // eslint-disable-next-line @typescript-eslint/no-require-imports
		((require('react-native-webview') as { WebView: unknown }).WebView as WebViewComponent)
	: null;

function html(shop: MapPoint | null, drop: MapPoint | null, labels: Record<string, string>) {
	// Coordinates and labels go in as JSON (never as raw strings in code).
	const data = JSON.stringify({ shop, drop, labels, tiles: TILE_URL });
	return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="${LEAFLET}/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="${LEAFLET}/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>html,body,#m{height:100%;margin:0}.dot{border-radius:50%;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}</style>
</head><body><div id="m"></div><script>
var D=${data};
var map=L.map('m',{zoomControl:false,attributionControl:true});
L.tileLayer(D.tiles,{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
function dot(c,s){return L.divIcon({className:'',html:'<div class="dot" style="width:'+s+'px;height:'+s+'px;background:'+c+'"></div>',iconSize:[s,s],iconAnchor:[s/2,s/2]});}
var pts=[];
if(D.shop){L.marker([D.shop.lat,D.shop.lng],{icon:dot('${colors.brand[600]}',18)}).addTo(map).bindTooltip(D.labels.shop);pts.push([D.shop.lat,D.shop.lng]);}
if(D.drop){L.marker([D.drop.lat,D.drop.lng],{icon:dot('${colors.brand[600]}',18)}).addTo(map).bindTooltip(D.labels.drop);pts.push([D.drop.lat,D.drop.lng]);}
var rider=null;
function fit(){var all=pts.slice();if(rider)all.push(rider.getLatLng());if(all.length>1)map.fitBounds(all,{padding:[36,36],maxZoom:17});else if(all.length)map.setView(all[0],16);}
function onMsg(e){try{var p=JSON.parse(e.data);if(!rider){rider=L.marker([p.lat,p.lng],{icon:dot('${colors.brand[600]}',22)}).addTo(map).bindTooltip(D.labels.rider);fit();}else{rider.setLatLng([p.lat,p.lng]);}}catch(x){}}
document.addEventListener('message',onMsg);window.addEventListener('message',onMsg);
fit();
</script></body></html>`;
}

export function LiveMap({
	shop,
	drop,
	rider,
	height = 220,
}: {
	shop: MapPoint | null;
	drop: MapPoint | null;
	rider: MapPoint | null;
	height?: number;
}) {
	const { t } = useLang();
	const ref = useRef<WebViewHandle>(null);
	const [failed, setFailed] = useState(false);
	const [loaded, setLoaded] = useState(false);
	// The page is built once per shop/drop pair; the rider moves by message.
	const source = useMemo(
		() => ({
			html: html(shop, drop, { shop: t('map.shop'), drop: t('map.you'), rider: t('map.rider') }),
			baseUrl: PAGE_BASE,
		}),
		[shop?.lat, shop?.lng, drop?.lat, drop?.lng, t],
	);

	useEffect(() => {
		if (loaded && rider) ref.current?.postMessage(JSON.stringify(rider));
	}, [loaded, rider?.lat, rider?.lng, rider]);

	if (failed || !WebView)
		return (
			<View style={[styles.box, styles.fallback, { height }]}>
				<AppText center color={colors.ink.muted}>
					{t('map.unavailable')}
				</AppText>
			</View>
		);
	return (
		<View style={[styles.box, { height }]}>
			<WebView
				ref={ref}
				originWhitelist={['https://*']}
				userAgent={USER_AGENT}
				source={source}
				onLoadEnd={() => setLoaded(true)}
				onError={() => setFailed(true)}
				javaScriptEnabled
				domStorageEnabled={false}
				setSupportMultipleWindows={false}
				// The page never needs the app: no bridge calls, no navigation away.
				onShouldStartLoadWithRequest={(r: ShouldStartLoadRequest) =>
					r.url.startsWith(PAGE_BASE) || r.url === 'about:blank' || r.url.startsWith('data:')
				}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	box: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface.soft },
	fallback: { alignItems: 'center', justifyContent: 'center', padding: 16 },
});
