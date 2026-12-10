/** Release-safety settings that live in app.json (security audit 2026-12). */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const app = JSON.parse(readFileSync(join(here, '..', 'app.json'), 'utf8')) as {
	expo: { android: { allowBackup?: boolean; blockedPermissions?: string[] } };
};

describe('Android release settings', () => {
	it('app data is not copied into Android/Google backups (SEC-F03)', () => {
		// Cached order list, basket and prefs live in AsyncStorage; tokens are in the keystore.
		expect(app.expo.android.allowBackup).toBe(false);
	});

	it('background location and microphone stay blocked', () => {
		expect(app.expo.android.blockedPermissions).toEqual(
			expect.arrayContaining([
				'android.permission.ACCESS_BACKGROUND_LOCATION',
				'android.permission.RECORD_AUDIO',
			]),
		);
	});
});
