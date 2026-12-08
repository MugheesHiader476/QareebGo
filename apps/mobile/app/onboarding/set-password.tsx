/**
 * Accounts from the SMS-login era have no password (hasPassword = false). While still signed in on
 * their own phone, they must set one before using the app (no skip). This is the ONLY way such an
 * account gets a password without staff help — knowing the number alone never is (D-089).
 */
import { passwordSchema } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api';
import { Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PasswordField } from '@/onboarding/password-field';
import { holdRecoveryCode } from '@/onboarding/recovery-code';

export default function SetPasswordScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const save = async () => {
		if (!passwordSchema.safeParse(password).success) return setError(t('auth.passwordInvalid'));
		if (password !== confirm) return setError(t('auth.mismatch'));
		setBusy(true);
		setError(null);
		try {
			const result = await api.auth.changePassword({ newPassword: password });
			holdRecoveryCode(result.recoveryCode);
			await queryClient.invalidateQueries({ queryKey: ['me'] });
			router.replace('/onboarding/recovery-code');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Header title={t('setPassword.title')} subtitle={t('setPassword.subtitle')} />
			<PasswordField
				testID="set-password-input"
				label={t('auth.newPasswordLabel')}
				value={password}
				onChangeText={setPassword}
				isNew
			/>
			<PasswordField
				testID="set-password-confirm"
				label={t('auth.confirmLabel')}
				value={confirm}
				onChangeText={setConfirm}
				isNew
				onSubmitEditing={() => void save()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			<Button
				testID="set-password-save"
				title={t('setPassword.submit')}
				icon="lock-closed-outline"
				loading={busy}
				onPress={() => void save()}
			/>
		</Screen>
	);
}
