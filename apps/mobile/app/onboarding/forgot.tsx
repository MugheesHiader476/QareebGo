/**
 * Forgot password (D-089): phone + the saved recovery code (or a staff reset code) + new password.
 * Knowing the phone number alone is never enough. Every other phone is logged out and a new
 * recovery code is shown once.
 */
import { normalisePkMobile, passwordSchema, resetCodeSchema } from '@qareebgo/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { api } from '@/api';
import { NoScreenshots } from '@/components/no-screenshots';
import { Button, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PasswordField } from '@/onboarding/password-field';
import { holdRecoveryCode } from '@/onboarding/recovery-code';
import { deviceInfo, useSignedIn } from '@/onboarding/use-signed-in';

const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/$/, '');

export default function ForgotPasswordScreen() {
	const { t } = useLang();
	const params = useLocalSearchParams<{ phone?: string }>();
	const done = useSignedIn();
	const [digits, setDigits] = useState(params.phone ? `0${params.phone.slice(3)}` : '');
	const [code, setCode] = useState('');
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const submit = async () => {
		const phone = normalisePkMobile(digits);
		if (!phone) return setError(t('auth.phoneInvalid'));
		if (!resetCodeSchema.safeParse(code).success) return setError(t('forgot.codeInvalid'));
		if (!passwordSchema.safeParse(password).success) return setError(t('auth.passwordInvalid'));
		if (password !== confirm) return setError(t('auth.mismatch'));
		setBusy(true);
		setError(null);
		try {
			const result = await api.auth.resetPassword({
				phone,
				code,
				newPassword: password,
				device: deviceInfo(),
			});
			holdRecoveryCode(result.recoveryCode);
			await done(result);
			router.replace('/onboarding/recovery-code');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<NoScreenshots tag="forgot-password" />
			<Header
				title={t('forgot.title')}
				subtitle={t('forgot.subtitle')}
				onBack={() => router.back()}
			/>
			<TextField
				testID="forgot-phone"
				label={t('auth.phoneLabel')}
				prefix="+92"
				value={digits}
				onChangeText={(v) => setDigits(v.replace(/[^0-9۰-۹]/g, '').slice(0, 11))}
				placeholder={t('auth.phonePlaceholder')}
				keyboardType="number-pad"
				maxLength={11}
			/>
			<TextField
				testID="forgot-code"
				label={t('forgot.codeLabel')}
				value={code}
				onChangeText={(v) => setCode(v.toUpperCase().slice(0, 24))}
				placeholder={t('forgot.codePlaceholder')}
				autoCapitalize="characters"
				autoCorrect={false}
				autoComplete="off"
				style={{ direction: 'ltr' }}
			/>
			<PasswordField
				testID="forgot-password-input"
				label={t('auth.newPasswordLabel')}
				value={password}
				onChangeText={setPassword}
				isNew
			/>
			<PasswordField
				testID="forgot-confirm"
				label={t('auth.confirmLabel')}
				value={confirm}
				onChangeText={setConfirm}
				isNew
				onSubmitEditing={() => void submit()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			<Button
				testID="forgot-submit"
				title={t('forgot.submit')}
				icon="key-outline"
				loading={busy}
				onPress={() => void submit()}
			/>
			<Notice tone="info">{t('forgot.noCode')}</Notice>
			{WEB_URL ? (
				<Button
					kind="ghost"
					icon="help-buoy-outline"
					title={t('forgot.support')}
					onPress={() => void Linking.openURL(`${WEB_URL}/support`)}
				/>
			) : null}
		</Screen>
	);
}
