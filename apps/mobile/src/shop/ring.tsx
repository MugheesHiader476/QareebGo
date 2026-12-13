/**
 * Full-screen new-order alarm (docs/plan/10 §3.3): loud ring on loop + vibration until the
 * owner opens the order or silences it. An auto-accepted order (D-095) rings and buzzes once only:
 * there is nothing to answer. Shown over any screen while the app is open; when the
 * app is closed the "orders" push channel rings instead (development build).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Modal, StyleSheet, Vibration, View } from 'react-native';
import { AppText, Button } from '@/components/ui';
import { useLang } from '@/i18n';
import { useRing } from '@/state/ring';
import { colors, radius, space } from '@/theme';
import ringSound from '../../assets/ring.wav';

const VIBRATION = [0, 700, 400, 700, 400];

export function RingOverlay() {
	const { t, rtl } = useLang();
	const ringing = useRing((s) => s.ringing);
	const stop = useRing((s) => s.stop);
	const player = useAudioPlayer(ringSound);
	const first = ringing[0];

	useEffect(() => {
		if (!first) return undefined;
		void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(
			() => undefined,
		);
		const once = !!first.autoAccepted;
		player.loop = !once;
		player.volume = 1;
		player.play();
		Vibration.vibrate(VIBRATION, !once);
		return () => {
			player.pause();
			Vibration.cancel();
		};
	}, [first, player]);

	if (!first) return null;

	return (
		<Modal visible transparent={false} animationType="fade" onRequestClose={() => stop()}>
			<View style={[styles.wrap, { direction: rtl ? 'rtl' : 'ltr' }]}>
				<View style={styles.bell}>
					<Ionicons name="notifications" size={72} color={colors.ink.inverse} />
				</View>
				<AppText variant="title" center color={colors.ink.inverse}>
					{t('shopOrders.newOrder')}
				</AppText>
				<AppText center color={colors.ink.inverse}>
					{first.autoAccepted
						? t('shopOrders.autoAcceptedBody', { orderNo: first.orderNo })
						: t('shopOrders.newOrderBody', { orderNo: first.orderNo })}
				</AppText>
				{ringing.length > 1 ? (
					<AppText center weight="bold" color={colors.ink.inverse}>
						{`+${ringing.length - 1}`}
					</AppText>
				) : null}
				<View style={styles.actions}>
					<Button
						testID="ring-open"
						icon="open"
						kind="secondary"
						title={t('shopOrders.openOrder')}
						onPress={() => {
							stop(first.orderId);
							router.push({ pathname: '/shop-order/[id]', params: { id: first.orderId } });
						}}
					/>
					<Button
						kind="secondary"
						icon="volume-mute"
						title={t('shopOrders.silence')}
						onPress={() => stop()}
					/>
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	wrap: {
		flex: 1,
		backgroundColor: colors.brand[600],
		alignItems: 'stretch',
		justifyContent: 'center',
		padding: space[6],
		gap: space[4],
	},
	bell: {
		alignSelf: 'center',
		width: 140,
		height: 140,
		borderRadius: radius.full,
		backgroundColor: 'rgba(255,255,255,0.18)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	actions: { gap: space[3], marginTop: space[6] },
});
