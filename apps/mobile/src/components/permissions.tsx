/**
 * Account → Permissions: what the app may use (location, notifications, camera), shown plainly
 * with one tap to allow — or to open the phone's settings when Android will not ask again.
 * Uses only modules already in the app (expo-location, expo-notifications, expo-image-picker).
 */
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

export type PermissionKind = 'location' | 'notifications' | 'camera';
export type PermissionState = 'granted' | 'ask' | 'blocked' | 'unknown';

type Raw = { granted: boolean; canAskAgain?: boolean };
const toState = (p: Raw): PermissionState =>
	p.granted ? 'granted' : p.canAskAgain === false ? 'blocked' : 'ask';

const GET: Record<PermissionKind, () => Promise<Raw>> = {
	location: () => Location.getForegroundPermissionsAsync(),
	notifications: () => Notifications.getPermissionsAsync(),
	camera: () => ImagePicker.getCameraPermissionsAsync(),
};
const ASK: Record<PermissionKind, () => Promise<Raw>> = {
	location: () => Location.requestForegroundPermissionsAsync(),
	notifications: () => Notifications.requestPermissionsAsync(),
	camera: () => ImagePicker.requestCameraPermissionsAsync(),
};

export function usePermissions(kinds: PermissionKind[]) {
	const [states, setStates] = useState<Partial<Record<PermissionKind, PermissionState>>>({});
	const key = kinds.join(',');

	const refresh = useCallback(async () => {
		const next: Partial<Record<PermissionKind, PermissionState>> = {};
		for (const k of key.split(',') as PermissionKind[]) {
			try {
				next[k] = toState(await GET[k]());
			} catch {
				next[k] = 'unknown';
			}
		}
		setStates(next);
	}, [key]);

	useEffect(() => {
		void refresh();
		// Coming back from the phone's settings → show the new answer.
		const sub = AppState.addEventListener('change', (s) => s === 'active' && void refresh());
		return () => sub.remove();
	}, [refresh]);

	const allow = async (kind: PermissionKind) => {
		if (states[kind] === 'blocked' || states[kind] === 'unknown') {
			await Linking.openSettings();
			return;
		}
		try {
			const answer = toState(await ASK[kind]());
			setStates((s) => ({ ...s, [kind]: answer }));
		} catch {
			await Linking.openSettings();
		}
	};

	return { states, allow, refresh };
}
