/** Step 2: phone number (+92 fixed, number keypad) → SMS code. */
import { normalisePkMobile } from '@qareebgo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet } from 'react-native';
import { AppText, Button, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { api } from '@/api';
import { useSession } from '@/state/session';
import { ICON_OF } from '@/onboarding/account-types';
import { colors, space } from '@/theme';

export default function PhoneScreen() {
	const { t } = useLang();
	const mode = useSession((s) => s.prefs.mode);
	const [digits, setDigits] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const phone = normalisePkMobile(`0${digits.replace(/^0/, '')}`);

	const send = async () => {
		if (!phone) {
			setError(t('phone.invalid'));
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const result = await api.auth.requestOtp({ phone });
			router.push({
				pathname: '/onboarding/otp',
				params: { requestId: result.requestId, phone, resendAfter: String(result.resendAfterSec) },
			});
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Header
				title={t('phone.title')}
				subtitle={t('phone.subtitle')}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/welcome'))}
			/>
			<Pressable
				accessibilityRole="button"
				onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/welcome'))}
				style={styles.as}>
				<Ionicons name={ICON_OF[mode]} size={18} color={colors.brand[700]} />
				<AppText variant="small" weight="semibold" color={colors.ink.strong} style={styles.flex}>
					{t('phone.as', { type: t(`welcome.${mode}.title`) })}
				</AppText>
				<AppText variant="small" weight="bold" color={colors.brand[700]}>
					{t('phone.changeType')}
				</AppText>
			</Pressable>
			<TextField
				testID="phone-input"
				label={t('phone.label')}
				prefix="+92"
				value={digits}
				onChangeText={(v) => setDigits(v.replace(/[^0-9]/g, '').slice(0, 11))}
				placeholder={t('phone.placeholder')}
				keyboardType="number-pad"
				autoComplete="tel"
				textContentType="telephoneNumber"
				maxLength={11}
				error={null}
				onSubmitEditing={() => void send()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			<Button
				testID="send-code"
				title={t('phone.send')}
				icon="chatbox-ellipses"
				loading={busy}
				onPress={() => void send()}
			/>
			<AppText variant="small" center color={colors.ink.muted}>
				{t('phone.note')}
			</AppText>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	as: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: 48,
		paddingHorizontal: space[4],
		borderRadius: 14,
		backgroundColor: colors.surface.tint,
	},
});
