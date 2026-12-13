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
import { api, APP_VERSION, queryClient } from '@/api';
import { i18n } from '@/i18n';
import { invalidateOrder } from '@/realtime';
import { RIDER_KEYS } from '@/rider/queries';
import { useRing } from '@/state/ring';
import { useSession } from '@/state/session';

export const pushSupported = () =>
	Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

type PushData = {
	type?: string;
	notificationId?: string;
	orderId?: string;
	orderNo?: string;
	deliveryId?: string;
	ticketId?: string;
	as?: string;
	chat?: string;
};

const BILL_TYPES = new Set(['billIssued', 'billPaid', 'billPaymentRejected']);
const COMPLAINT_TYPES = new Set(['complaintShop', 'complaintMessage', 'complaintClosed']);

/** Shop-side delivery news opens the shop's order; rider news opens rider mode. */
const SHOP_DELIVERY_TYPES = new Set([
	'riderAssignedShop',
	'noRiderFoundShop',
	'riderDroppedShop',
	'returnStartedShop',
]);
const RIDER_TYPES = new Set(['riderApproved', 'riderRejected', 'riderNeedsInfo', 'riderSuspended']);

async function createChannels() {
	await Notifications.setNotificationChannelAsync('orders', {
		name: i18n.t('push.ordersChannel'),
		importance: Notifications.AndroidImportance.MAX,
		sound: 'ring.wav',
		vibrationPattern: [0, 600, 300, 600, 300, 600],
		lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
		bypassDnd: false,
	});
	// Rider job offers ring like new orders do for shops (docs/plan/10 §5 job_offers_rider).
	await Notifications.setNotificationChannelAsync('jobs', {
		name: i18n.t('push.jobsChannel'),
		importance: Notifications.AndroidImportance.MAX,
		sound: 'ring.wav',
		vibrationPattern: [0, 500, 300, 500, 300, 500],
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
	// D-084: a chat message opens that order's chat.
	if (data.chat && data.orderId) {
		void queryClient.invalidateQueries({ queryKey: ['chat'] });
		if (opened)
			router.push({
				pathname: '/chat/[orderId]',
				params: { orderId: data.orderId, as: data.as === 'shop' ? 'shop' : 'buyer' },
			});
		return;
	}
	// D-105: running low / sold out opens the shop's Products tab.
	if (data.type === 'lowStockShop' || data.type === 'soldOutShop') {
		void queryClient.invalidateQueries({ queryKey: ['shop-products'] });
		if (opened) router.push('/shop/products');
		return;
	}
	// M5: weekly bills open the shop's Money tab; complaints open the complaint.
	if (data.type && BILL_TYPES.has(data.type)) {
		void queryClient.invalidateQueries({ queryKey: ['shop-money'] });
		if (opened) router.push('/shop/earnings');
		return;
	}
	if (data.type && COMPLAINT_TYPES.has(data.type) && data.ticketId) {
		void queryClient.invalidateQueries({ queryKey: ['ticket', data.ticketId] });
		if (opened)
			router.push({
				pathname: '/ticket/[id]',
				params: { id: data.ticketId, ...(data.as === 'shop' ? { as: 'shop' } : {}) },
			});
		return;
	}
	if (data.type === 'jobOffer' || data.type === 'jobCancelledRider') {
		// The offer alarm reads GET /rider/offers; a fresh list makes it ring in the app.
		void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.offers });
		void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.active });
		if (opened) router.push('/rider/jobs');
		return;
	}
	if (data.type && RIDER_TYPES.has(data.type)) {
		void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.me });
		if (opened) router.push('/rider-onboarding');
		return;
	}
	if (data.type && SHOP_DELIVERY_TYPES.has(data.type) && data.orderId) {
		if (opened) router.push({ pathname: '/shop-order/[id]', params: { id: data.orderId } });
		return;
	}
	if ((data.type === 'orderPlacedShop' || data.type === 'orderAutoAcceptedShop') && data.orderId) {
		if (opened) router.push({ pathname: '/shop-order/[id]', params: { id: data.orderId } });
		else
			useRing.getState().ring({
				orderId: data.orderId,
				orderNo: data.orderNo ?? '',
				autoAccepted: data.type === 'orderAutoAcceptedShop',
			});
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
