/**
 * Opens the battery-saver guide once on this phone, the first time an approved shop or rider
 * reaches their tabs (doc 18 §2.5). Always reachable later from Account.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

const shownKey = (mode: 'shop' | 'rider') => `battery-guide-shown:${mode}`;

export function useBatteryGuideOnce(mode: 'shop' | 'rider', ready: boolean) {
	useEffect(() => {
		if (!ready || Platform.OS !== 'android') return;
		let cancelled = false;
		void (async () => {
			const shown = await AsyncStorage.getItem(shownKey(mode)).catch(() => '1');
			if (shown || cancelled) return;
			await AsyncStorage.setItem(shownKey(mode), '1').catch(() => undefined);
			router.push('/battery-guide');
		})();
		return () => {
			cancelled = true;
		};
	}, [mode, ready]);
}
