/** Account → Change password (current password needed; other phones are logged out). */
import { passwordSchema } from '@qareebgo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api';
import { Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PasswordField } from '@/onboarding/password-field';

export default function ChangePasswordScreen() {
	const { t } = useLang();
	const [current, setCurrent] = useState('');
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [ok, setOk] = useState(false);
	const [busy, setBusy] = useState(false);

	const save = async () => {
		if (!passwordSchema.safeParse(password).success) return setError(t('auth.passwordInvalid'));
		if (password !== confirm) return setError(t('auth.mismatch'));
		setBusy(true);
		setError(null);
		try {
			await api.auth.changePassword({ currentPassword: current, newPassword: password });
			setOk(true);
			setCurrent('');
			setPassword('');
			setConfirm('');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Header
				title={t('changePassword.title')}
				subtitle={t('changePassword.subtitle')}
				onBack={() => router.back()}
			/>
			<PasswordField
				testID="current-password"
				label={t('auth.currentPasswordLabel')}
				value={current}
				onChangeText={setCurrent}
			/>
			<PasswordField
				testID="new-password"
				label={t('auth.newPasswordLabel')}
				value={password}
				onChangeText={setPassword}
				isNew
			/>
			<PasswordField
				testID="new-password-confirm"
				label={t('auth.confirmLabel')}
				value={confirm}
				onChangeText={setConfirm}
				isNew
				onSubmitEditing={() => void save()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			{ok ? <Notice tone="success">{t('changePassword.done')}</Notice> : null}
			<Button
				testID="change-password-save"
				title={t('changePassword.submit')}
				icon="lock-closed-outline"
				loading={busy}
				onPress={() => void save()}
			/>
		</Screen>
	);
}
