/** The one API client the app uses (packages/api-client + secure token storage). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createApiClient } from '@qareebgo/api-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { RIDER_LOCATION_TASK } from '@/rider/task-name';
import { useStockQueue } from '@/shop/stock-queue';
import { useBasket } from '@/state/basket';
import { useRing } from '@/state/ring';
import { tokenStore, useSession } from '@/state/session';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:4000/v1';
export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';

export const api = createApiClient({
	baseUrl: API_URL,
	tokens: tokenStore,
	appVersion: APP_VERSION,
	// Refresh refused, session revoked or account blocked → back to the phone screen.
	onSessionEnded: () => {
		void clearLocalData().then(() => useSession.getState().signedOut());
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

/** Saved copy of the data cache (offline start); see the root layout for what is kept. */
export const queryPersister = createAsyncStoragePersister({
	storage: AsyncStorage,
	key: 'qg.query-cache',
});

/**
 * Forget everything the last user left on this phone (logout or session ended): data cache in
 * memory and on disk, basket, any ringing alarm and rider location sharing. Phones are often
 * shared in a family.
 */
export async function clearLocalData() {
	queryClient.clear();
	useBasket.getState().clear();
	// Unsent stock switches belong to the shop that was signed in (D-106).
	useStockQueue.setState({ pending: {}, offline: false, refused: null });
	useRing.getState().stop();
	// A logged-out phone must stop sharing the rider's location.
	const sharing = await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK).catch(
		() => false,
	);
	if (sharing) await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK).catch(() => undefined);
	await Promise.resolve(queryPersister.removeClient()).catch(() => undefined);
}
