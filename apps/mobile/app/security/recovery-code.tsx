/** Account → New recovery code (password needed; the old code stops working). */
import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api';
import { Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PasswordField } from '@/onboarding/password-field';
import { holdRecoveryCode } from '@/onboarding/recovery-code';

export default function NewRecoveryCodeScreen() {
	const { t } = useLang();
	const [password, setPassword] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const make = async () => {
		if (!password) return;
		setBusy(true);
		setError(null);
		try {
			const { recoveryCode } = await api.auth.newRecoveryCode(password);
			holdRecoveryCode(recoveryCode);
			router.replace({ pathname: '/onboarding/recovery-code', params: { next: 'back' } });
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Header
				title={t('recovery.newTitle')}
				subtitle={t('recovery.newBody')}
				onBack={() => router.back()}
			/>
			<PasswordField
				testID="recovery-password"
				label={t('auth.passwordLabel')}
				value={password}
				onChangeText={setPassword}
				onSubmitEditing={() => void make()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			<Button
				testID="recovery-make"
				title={t('recovery.make')}
				icon="key-outline"
				loading={busy}
				onPress={() => void make()}
			/>
		</Screen>
	);
}
