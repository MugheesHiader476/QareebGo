/** The one API client the app uses (packages/api-client + secure token storage). */
import { createApiClient } from '@qareebgo/api-client';
import { QueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { tokenStore, useSession } from '@/state/session';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:4000/v1';
export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';

export const api = createApiClient({
	baseUrl: API_URL,
	tokens: tokenStore,
	appVersion: APP_VERSION,
	// Refresh refused, session revoked or account blocked → back to the phone screen.
	onSessionEnded: () => {
		void useSession.getState().signedOut();
	},
});

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			// Cheap phones and prepaid data: avoid needless refetching.
			staleTime: 60_000,
			retry: (count, error) => count < 2 && (error as { isNetwork?: boolean }).isNetwork === true,
		},
	},
});
