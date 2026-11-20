/**
 * Push notifications (task 3.5, docs/plan/12 §2):
 *  - Android channels: "orders" (loud, own ring sound — a new order for a shop) and "updates".
 *  - The device token (FCM) goes to PUT /me/device; the server sends pushes through Firebase.
 *  - Receiving a push acknowledges it, so the server skips the SMS fallback (60 s).
 * Expo Go cannot receive pushes: there we rely on the live socket and the inbox instead.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api, APP_VERSION } from '@/api';
import { i18n } from '@/i18n';
import { invalidateOrder } from '@/realtime';
import { useRing } from '@/state/ring';
import { useSession } from '@/state/session';

export const pushSupported = () =>
	Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

type PushData = { type?: string; notificationId?: string; orderId?: string; orderNo?: string };

async function createChannels() {
	await Notifications.setNotificationChannelAsync('orders', {
		name: i18n.t('push.ordersChannel'),
		importance: Notifications.AndroidImportance.MAX,
		sound: 'ring.wav',
		vibrationPattern: [0, 600, 300, 600, 300, 600],
		lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
		bypassDnd: false,
	});
	await Notifications.setNotificationChannelAsync('updates', {
		name: i18n.t('push.updatesChannel'),
		importance: Notifications.AndroidImportance.HIGH,
	});
}

async function register() {
	await createChannels();
	const current = await Notifications.getPermissionsAsync();
	const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
	if (!granted) return;
	const token = await Notifications.getDevicePushTokenAsync();
	if (typeof token.data === 'string') {
		await api.me.updateDevice({ fcmToken: token.data, appVersion: APP_VERSION });
	}
}

function handle(data: PushData, opened: boolean) {
	if (data.notificationId) void api.notifications.ack(data.notificationId).catch(() => undefined);
	if (data.orderId) invalidateOrder(data.orderId);
	if (data.type === 'orderPlacedShop' && data.orderId) {
		if (opened) router.push({ pathname: '/shop-order/[id]', params: { id: data.orderId } });
		else useRing.getState().ring({ orderId: data.orderId, orderNo: data.orderNo ?? '' });
		return;
	}
	if (opened && data.orderId)
		router.push({ pathname: '/order/[id]', params: { id: data.orderId } });
}

/** Mount once (root layout). Registers when logged in; handles pushes while the app is open. */
export function usePush() {
	const loggedIn = useSession((s) => s.loggedIn);

	useEffect(() => {
		if (!loggedIn || !pushSupported()) return undefined;
		Notifications.setNotificationHandler({
			// While the app is open the ring overlay / live screen shows it instead of a banner.
			handleNotification: async () => ({
				shouldShowBanner: false,
				shouldShowList: true,
				shouldPlaySound: false,
				shouldSetBadge: false,
			}),
		});
		void register().catch(() => undefined);
		const received = Notifications.addNotificationReceivedListener((n) =>
			handle(n.request.content.data as PushData, false),
		);
		const opened = Notifications.addNotificationResponseReceivedListener((r) =>
			handle(r.notification.request.content.data as PushData, true),
		);
		return () => {
			received.remove();
			opened.remove();
		};
	}, [loggedIn]);
}
