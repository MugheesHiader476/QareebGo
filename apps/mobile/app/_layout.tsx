/**
 * Root: fonts, session restore, data client (with offline cache), live updates, push, splash.
 */
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import {
	NotoNaskhArabic_400Regular,
	NotoNaskhArabic_600SemiBold,
	NotoNaskhArabic_700Bold,
} from '@expo-google-fonts/noto-naskh-arabic';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { APP_VERSION, queryClient } from '@/api';
import { ShopSwitchSheet } from '@/components/market';
import '@/i18n';
import { usePush } from '@/push';
import { useRealtime } from '@/realtime';
import { RingOverlay } from '@/shop/ring';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

void SplashScreen.preventAutoHideAsync();

/**
 * Offline cache (docs/plan/10 §6): browsing data and the buyer's order list survive a restart so
 * the app opens with something on screen on a weak connection. Never personal details such as
 * addresses, phone numbers or the shop's incoming orders.
 */
const CACHED_QUERIES = new Set(['home', 'categories', 'browse', 'orders']);
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'qg.query-cache' });
const persistOptions = {
	persister,
	maxAge: 24 * 60 * 60 * 1000,
	buster: APP_VERSION,
	dehydrateOptions: {
		shouldDehydrateQuery: (q: { queryKey: readonly unknown[]; state: { status: string } }) =>
			q.state.status === 'success' && CACHED_QUERIES.has(String(q.queryKey[0])),
	},
};

export default function RootLayout() {
	const [fontsLoaded] = useFonts({
		Inter_400Regular,
		Inter_600SemiBold,
		Inter_700Bold,
		NotoNaskhArabic_400Regular,
		NotoNaskhArabic_600SemiBold,
		NotoNaskhArabic_700Bold,
	});
	const ready = useSession((s) => s.ready);
	const hydrate = useSession((s) => s.hydrate);

	useRealtime();
	usePush();

	useEffect(() => {
		void hydrate();
	}, [hydrate]);

	useEffect(() => {
		if (fontsLoaded && ready) void SplashScreen.hideAsync();
	}, [fontsLoaded, ready]);

	if (!fontsLoaded || !ready) return null;

	return (
		<SafeAreaProvider>
			<PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
				<StatusBar style="dark" />
				<Stack
					screenOptions={{
						headerShown: false,
						contentStyle: { backgroundColor: colors.surface.DEFAULT },
					}}
				/>
				<ShopSwitchSheet />
				<RingOverlay />
			</PersistQueryClientProvider>
		</SafeAreaProvider>
	);
}
