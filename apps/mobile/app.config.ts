/**
 * Adds the Firebase app file (push notifications) to app.json's settings. The file is not in git:
 * locally it is `google-services.json` here; EAS cloud builds get it from the private EAS file
 * variable GOOGLE_SERVICES_JSON (D-066).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Production builds must talk to the API over HTTPS only (docs/plan/13 §2: no cleartext). Release
 * builds already block cleartext traffic by default; this stops a wrong API address being shipped.
 */
/**
 * A store build must not use OpenStreetMap's public tile servers (their usage policy forbids app
 * traffic — D-086): set EXPO_PUBLIC_MAP_TILE_URL to a paid or self-hosted tile service.
 */
function assertProductionMapTiles() {
	if (process.env.EAS_BUILD_PROFILE !== 'production') return;
	const tiles = process.env.EXPO_PUBLIC_MAP_TILE_URL ?? '';
	if (!tiles.startsWith('https://') || tiles.includes('tile.openstreetmap.org'))
		throw new Error(
			'Production build needs EXPO_PUBLIC_MAP_TILE_URL (https, not tile.openstreetmap.org)',
		);
}

function assertProductionApiUrl() {
	if (process.env.EAS_BUILD_PROFILE !== 'production') return;
	const url = process.env.EXPO_PUBLIC_API_URL ?? '';
	if (!url.startsWith('https://'))
		throw new Error(
			`Production build needs an https:// EXPO_PUBLIC_API_URL (got "${url || 'nothing'}")`,
		);
}

export default ({ config }: ConfigContext): ExpoConfig => {
	assertProductionApiUrl();
	assertProductionMapTiles();
	return {
		...config,
		android: {
			...config.android,
			googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
		},
	} as ExpoConfig;
};
