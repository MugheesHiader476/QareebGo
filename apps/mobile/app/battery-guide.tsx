/**
 * Battery-saver guide + "Test ring" (doc 18 §2.5, D-096). Shows the steps for this phone's maker,
 * opens Android's battery-optimisation list (falls back to the app's own settings page), and sends
 * a test push on the channel real orders / job offers use. The app does NOT ask for the restricted
 * REQUEST_IGNORE_BATTERY_OPTIMIZATIONS permission (Play policy).
 */
import Constants from 'expo-constants';
import { ActivityAction, startActivityAsync } from 'expo-intent-launcher';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { makerOf } from '@/battery/makers';
import { AppText, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, radius, space } from '@/theme';

const APP_ID = Constants.expoConfig?.android?.package ?? 'pk.qareebgo.app';

function androidMaker() {
	const c = Platform.constants as { Manufacturer?: string; Brand?: string };
	return makerOf(c.Manufacturer, c.Brand);
}

async function openBatterySettings() {
	try {
		await startActivityAsync(ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
	} catch {
		try {
			await startActivityAsync(ActivityAction.APPLICATION_DETAILS_SETTINGS, {
				data: `package:${APP_ID}`,
			});
		} catch {
			await Linking.openSettings();
		}
	}
}

export default function BatteryGuideScreen() {
	const { t } = useLang();
	const mode = useSession((s) => s.prefs.mode);
	const maker = Platform.OS === 'android' ? androidMaker() : 'other';
	const ring = useMutation({ mutationFn: () => api.notifications.testRing() });
	const steps = ['s1', 's2', 's3'] as const;

	return (
		<Screen>
			<Header title={t('batteryGuide.title')} />
			<AppText color={colors.ink.muted}>
				{t(mode === 'rider' ? 'batteryGuide.intro.rider' : 'batteryGuide.intro.shop')}
			</AppText>
			<AppText weight="semibold" color={colors.ink.strong}>
				{t('batteryGuide.phone', { maker: t(`batteryGuide.makers.${maker}`) })}
			</AppText>

			<Card style={styles.gap}>
				{steps.map((step, i) => (
					<View key={step} style={styles.step}>
						<View style={styles.badge}>
							<AppText weight="bold" color={colors.ink.inverse}>
								{String(i + 1)}
							</AppText>
						</View>
						<View style={styles.flex}>
							<AppText variant="small" color={colors.ink.muted}>
								{t('batteryGuide.stepLabel', { n: i + 1 })}
							</AppText>
							<AppText color={colors.ink.strong}>
								{t(`batteryGuide.steps.${maker}.${step}`)}
							</AppText>
						</View>
					</View>
				))}
				<Button
					testID="open-battery-settings"
					icon="battery-charging-outline"
					title={t('batteryGuide.openSettings')}
					onPress={() => void openBatterySettings()}
				/>
			</Card>

			<Card style={styles.gap}>
				<AppText variant="heading" color={colors.ink.strong}>
					{t('batteryGuide.testTitle')}
				</AppText>
				<AppText variant="small" color={colors.ink.muted}>
					{t('batteryGuide.testHelp')}
				</AppText>
				<Button
					testID="test-ring"
					kind="secondary"
					icon="notifications-outline"
					title={t('batteryGuide.testRing')}
					loading={ring.isPending}
					onPress={() => ring.mutate()}
				/>
				{ring.isError ? <Notice tone="problem">{errorMessage(t, ring.error)}</Notice> : null}
				{ring.data ? (
					ring.data.devices === 0 ? (
						<Notice tone="problem">{t('batteryGuide.noDevice')}</Notice>
					) : (
						<Notice tone="success">{t('batteryGuide.testSent')}</Notice>
					)
				) : null}
			</Card>

			<Button
				kind="ghost"
				icon="checkmark"
				title={t('batteryGuide.done')}
				onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
			/>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[3] },
	step: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
	badge: {
		width: 32,
		height: 32,
		borderRadius: radius.full,
		backgroundColor: colors.brand[600],
		alignItems: 'center',
		justifyContent: 'center',
	},
});
