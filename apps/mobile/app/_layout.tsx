/**
 * Root: fonts, session restore, data client (with offline cache), live updates, push, splash.
 */
// Import each weight from its own path: the package root references every weight and style,
// so Metro would ship all of them (18 Inter + 4 Noto files, ~6 MB) for the 3 + 3 we use.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { NotoNaskhArabic_400Regular } from '@expo-google-fonts/noto-naskh-arabic/400Regular';
import { NotoNaskhArabic_600SemiBold } from '@expo-google-fonts/noto-naskh-arabic/600SemiBold';
import { NotoNaskhArabic_700Bold } from '@expo-google-fonts/noto-naskh-arabic/700Bold';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { APP_VERSION, queryClient, queryPersister } from '@/api';
import { ShopSwitchSheet } from '@/components/market';
import '@/i18n';
import { usePush } from '@/push';
import { useRealtime } from '@/realtime';
// Defines the rider location task when the app starts (the foreground service calls it).
import '@/rider/location';
import { OfferAlarm } from '@/rider/offer-alarm';
import { RingOverlay } from '@/shop/ring';
import { initSentry, wrapRoot } from '@/sentry';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

initSentry();

void SplashScreen.preventAutoHideAsync();

/**
 * Offline cache (docs/plan/10 §6): browsing data and the buyer's order list survive a restart so
 * the app opens with something on screen on a weak connection (D-063). Keys use the saved
 * address id, never the location; never phone numbers or the shop's incoming orders. Cleared on
 * logout (clearLocalData).
 */
const CACHED_QUERIES = new Set(['home', 'categories', 'browse', 'orders']);
const persistOptions = {
	persister: queryPersister,
	maxAge: 24 * 60 * 60 * 1000,
	buster: APP_VERSION,
	dehydrateOptions: {
		shouldDehydrateQuery: (q: { queryKey: readonly unknown[]; state: { status: string } }) =>
			q.state.status === 'success' && CACHED_QUERIES.has(String(q.queryKey[0])),
	},
};

function RootLayout() {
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
						contentStyle: { backgroundColor: colors.surface.soft },
					}}
				/>
				<ShopSwitchSheet />
				<RingOverlay />
				<OfferAlarm />
			</PersistQueryClientProvider>
		</SafeAreaProvider>
	);
}

export default wrapRoot(RootLayout);
