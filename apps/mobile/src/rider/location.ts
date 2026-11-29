/**
 * Rider location (task 4.6; docs/plan/08 §5, 10 §6):
 *  - ONLINE: a point every ~30 s so dispatch can find nearby riders.
 *  - ON A JOB: every ~10 s, uploaded in batches (~15 s) — buyer and shop see the rider move.
 *  - Android: a FOREGROUND SERVICE with a visible notification keeps updates going with the
 *    screen off. Only "while using the app" permission is needed — no background location
 *    (blocked in app.json, D-071). The service must be started while the app is open.
 *  - Offline: up to 500 points wait in memory and go with the next upload.
 *  - Expo Go has no foreground service: there we watch the position while the app is open.
 */
import { requireOptionalNativeModule } from 'expo';
import * as Location from 'expo-location';
import type * as TaskManagerNs from 'expo-task-manager';
import { api } from '@/api';
import { i18n } from '@/i18n';
import { colors } from '@/theme';
import { RIDER_LOCATION_TASK } from './task-name';

/**
 * expo-task-manager throws on import when the app build has no native part for it (an APK
 * built before M4, Expo Go). Load it only when present; otherwise the position is watched while
 * the app is open, and nothing crashes until the new development build is installed.
 */
type TaskManagerModule = typeof TaskManagerNs;
const TaskManager: TaskManagerModule | null = requireOptionalNativeModule('ExpoTaskManager')
	? // eslint-disable-next-line @typescript-eslint/no-require-imports
		(require('expo-task-manager') as TaskManagerModule)
	: null;

type Point = { lat: number; lng: number; accuracyM?: number; speedMps?: number; at: string };
export type TrackingMode = 'online' | 'job';

const MAX_BUFFER = 500;
const buffer: Point[] = [];
let watcher: Location.LocationSubscription | null = null;
let current: TrackingMode | null = null;
let flushing = false;

const toPoint = (l: Location.LocationObject): Point => ({
	lat: l.coords.latitude,
	lng: l.coords.longitude,
	...(l.coords.accuracy != null ? { accuracyM: Math.max(0, l.coords.accuracy) } : {}),
	...(l.coords.speed != null && l.coords.speed >= 0
		? { speedMps: Math.min(100, l.coords.speed) }
		: {}),
	at: new Date(l.timestamp).toISOString(),
});

async function flush(): Promise<void> {
	if (flushing || buffer.length === 0) return;
	flushing = true;
	const batch = buffer.splice(0, buffer.length);
	try {
		await api.rider.location({ points: batch });
	} catch (error) {
		const e = error as { isNetwork?: boolean; status?: number };
		// No signal: keep the newest points for later. Refused (offline/not a rider): drop them.
		if (e.isNetwork || (e.status ?? 0) >= 500) buffer.unshift(...batch.slice(-MAX_BUFFER));
		if (buffer.length > MAX_BUFFER) buffer.splice(0, buffer.length - MAX_BUFFER);
	} finally {
		flushing = false;
	}
}

function add(locations: Location.LocationObject[]) {
	buffer.push(...locations.map(toPoint));
	if (buffer.length > MAX_BUFFER) buffer.splice(0, buffer.length - MAX_BUFFER);
	void flush();
}

// Must be defined when the JS bundle loads (the service calls it), so this file is imported by
// the root layout.
if (TaskManager && !TaskManager.isTaskDefined(RIDER_LOCATION_TASK)) {
	TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
		RIDER_LOCATION_TASK,
		async ({ data, error }) => {
			if (error || !data?.locations?.length) return;
			add(data.locations);
		},
	);
}

/** Asks for "while using the app" location. Returns false if refused. */
export async function ensureLocationPermission(): Promise<boolean> {
	const now = await Location.getForegroundPermissionsAsync();
	if (now.granted) return true;
	return (await Location.requestForegroundPermissionsAsync()).granted;
}

/** One point right away (going online must not wait 30 s to be found). */
export async function sendCurrentPosition(): Promise<void> {
	const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
	add([position]);
	await flush();
}

/**
 * The moment a job is accepted (like inDrive): switch to fast job tracking (a point every 10 s,
 * foreground service with its notification) and send the current position at once, so the shop
 * and buyer see the rider on their map straight away — without waiting for the next status check.
 */
export async function startJobTracking(): Promise<void> {
	await startTracking('job');
	await sendCurrentPosition().catch(() => undefined);
}

export async function startTracking(mode: TrackingMode): Promise<void> {
	if (current === mode) return;
	if (!(await ensureLocationPermission())) throw new Error('LOCATION_PERMISSION');
	await stopTracking();
	const options: Location.LocationTaskOptions = {
		accuracy: mode === 'job' ? Location.Accuracy.High : Location.Accuracy.Balanced,
		timeInterval: mode === 'job' ? 10_000 : 30_000,
		distanceInterval: mode === 'job' ? 10 : 50,
		deferredUpdatesInterval: mode === 'job' ? 15_000 : 30_000,
		pausesUpdatesAutomatically: false,
		foregroundService: {
			notificationTitle: i18n.t('rider.trackingTitle'),
			notificationBody: i18n.t('rider.trackingBody'),
			notificationColor: colors.brand[600],
			killServiceOnDestroy: false,
		},
	};
	try {
		if (!TaskManager) throw new Error('NO_TASK_MANAGER');
		await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, options);
	} catch {
		// Expo Go / service not allowed: follow the position while the app is open instead.
		watcher = await Location.watchPositionAsync(
			{
				accuracy: options.accuracy ?? Location.Accuracy.Balanced,
				timeInterval: options.timeInterval,
				distanceInterval: options.distanceInterval,
			},
			(l) => add([l]),
		);
	}
	current = mode;
}

export async function stopTracking(): Promise<void> {
	current = null;
	watcher?.remove();
	watcher = null;
	const started = await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK).catch(
		() => false,
	);
	if (started) await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK).catch(() => undefined);
	await flush();
}
