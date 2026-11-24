/** Step 3: 6-digit code with a resend countdown. SMS auto-fill arrives with the development build (M3). */
import { type AccountType, maskPhone } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { NoScreenshots } from '@/components/no-screenshots';
import { AppText, Button, CodeBoxes, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { api, APP_VERSION } from '@/api';
import { ICON_OF } from '@/onboarding/account-types';
import { ACCOUNT_TYPE_OF, MODE_OF, useSession, type Mode } from '@/state/session';
import { colors, space } from '@/theme';
import { getLocales } from 'expo-localization';

export default function OtpScreen() {
	const { t, lang } = useLang();
	const params = useLocalSearchParams<{ requestId: string; phone: string; resendAfter: string }>();
	const [requestId, setRequestId] = useState(params.requestId);
	const [code, setCode] = useState('');
	const [registeredAs, setRegisteredAs] = useState<Mode | null>(null);
	const mode = useSession((s) => s.prefs.mode);
	const setMode = useSession((s) => s.setMode);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [wait, setWait] = useState(Number(params.resendAfter ?? 60));
	const signedIn = useSession((s) => s.signedIn);
	const queryClient = useQueryClient();

	useEffect(() => {
		if (wait <= 0) return;
		const timer = setTimeout(() => setWait((w) => w - 1), 1000);
		return () => clearTimeout(timer);
	}, [wait]);

	const verify = async (value = code, as: Mode = mode) => {
		if (!/^\d{6}$/.test(value)) return;
		setBusy(true);
		setError(null);
		setRegisteredAs(null);
		try {
			const result = await api.auth.verifyOtp({
				requestId,
				code: value,
				accountType: ACCOUNT_TYPE_OF[as],
				device: {
					platform: 'android',
					appVersion: APP_VERSION,
					locale: getLocales()[0]?.languageTag,
				},
			});
			// Remember the language the person chose before logging in.
			if (result.user.preferredLang !== lang) {
				const user = await api.me.update({ preferredLang: lang });
				queryClient.setQueryData(['me'], user);
				signedIn(user);
			} else {
				queryClient.setQueryData(['me'], result.user);
				signedIn(result.user);
			}
			router.replace('/');
		} catch (e) {
			const err = e as { code?: string; details?: { registeredAs?: AccountType } };
			if (err.code === 'ACCOUNT_TYPE_MISMATCH' && err.details?.registeredAs) {
				// The code is still valid: offer to continue as the type this number already has.
				setRegisteredAs(MODE_OF[err.details.registeredAs]);
			} else {
				setError(errorMessage(t, e));
				setCode('');
			}
		} finally {
			setBusy(false);
		}
	};

	const continueAs = async (next: Mode) => {
		await setMode(next);
		await verify(code, next);
	};

	const resend = async () => {
		setError(null);
		try {
			const result = await api.auth.requestOtp({ phone: params.phone });
			setRequestId(result.requestId);
			setWait(result.resendAfterSec);
		} catch (e) {
			setError(errorMessage(t, e));
		}
	};

	return (
		<Screen>
			<NoScreenshots tag="otp" />
			<Header
				title={t('otp.title')}
				subtitle={t('otp.subtitle', { phone: maskPhone(params.phone ?? '') })}
				onBack={() => router.back()}
			/>
			<View style={styles.code}>
				<AppText variant="small" weight="semibold" color={colors.ink.strong}>
					{t('otp.label')}
				</AppText>
				<CodeBoxes
					testID="otp-input"
					length={6}
					value={code}
					autoFocus
					error={Boolean(error)}
					onChange={(next) => {
						setCode(next);
						if (next.length === 6) void verify(next);
					}}
				/>
			</View>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			{registeredAs ? (
				<View style={styles.mismatch}>
					<Notice tone="info">
						{t('otp.registeredAs', {
							type: t(`welcome.${registeredAs}.title`),
							chosen: t(`welcome.${mode}.title`),
						})}
					</Notice>
					<Button
						testID="continue-as"
						icon={ICON_OF[registeredAs]}
						title={t('otp.continueAs', { type: t(`welcome.${registeredAs}.title`) })}
						loading={busy}
						onPress={() => void continueAs(registeredAs)}
					/>
					<Button
						kind="secondary"
						icon="call-outline"
						title={t('otp.otherNumber')}
						onPress={() => router.replace('/onboarding/phone')}
					/>
				</View>
			) : null}
			<Button
				testID="verify-code"
				title={t('otp.verify')}
				icon="checkmark"
				loading={busy}
				disabled={code.length !== 6}
				onPress={() => void verify()}
			/>
			{wait > 0 ? (
				<AppText center color={colors.ink.muted}>
					{t('otp.resendIn', { seconds: wait })}
				</AppText>
			) : (
				<Button kind="ghost" title={t('otp.resend')} icon="refresh" onPress={() => void resend()} />
			)}
			<Pressable accessibilityRole="button" onPress={() => router.replace('/onboarding/phone')}>
				<AppText center weight="semibold" color={colors.brand[700]}>
					{t('otp.changeNumber')}
				</AppText>
			</Pressable>
		</Screen>
	);
}

const styles = StyleSheet.create({ code: { gap: space[2] }, mismatch: { gap: space[3] } });
