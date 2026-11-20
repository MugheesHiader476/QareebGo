/**
 * Adds the Firebase app file (push notifications) to app.json's settings. The file is not in git:
 * locally it is `google-services.json` here; EAS cloud builds get it from the private EAS file
 * variable GOOGLE_SERVICES_JSON (D-066).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig =>
	({
		...config,
		android: {
			...config.android,
			googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
		},
	}) as ExpoConfig;
