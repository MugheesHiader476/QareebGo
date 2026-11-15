/** Root: fonts, session restore, data client, splash screen. */
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import {
	NotoNaskhArabic_400Regular,
	NotoNaskhArabic_600SemiBold,
	NotoNaskhArabic_700Bold,
} from '@expo-google-fonts/noto-naskh-arabic';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api';
import '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

void SplashScreen.preventAutoHideAsync();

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

	useEffect(() => {
		void hydrate();
	}, [hydrate]);

	useEffect(() => {
		if (fontsLoaded && ready) void SplashScreen.hideAsync();
	}, [fontsLoaded, ready]);

	if (!fontsLoaded || !ready) return null;

	return (
		<SafeAreaProvider>
			<QueryClientProvider client={queryClient}>
				<StatusBar style="dark" />
				<Stack
					screenOptions={{
						headerShown: false,
						contentStyle: { backgroundColor: colors.surface.DEFAULT },
					}}
				/>
			</QueryClientProvider>
		</SafeAreaProvider>
	);
}
