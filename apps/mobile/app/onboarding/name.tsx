/** Step 4: the person's name (shops and riders see the first name only). */
import { updateMeBody } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Button, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { api } from '@/api';

export default function NameScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const [name, setName] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const save = async () => {
		if (!updateMeBody.safeParse({ fullName: name }).success) {
			setError(t('name.invalid'));
			return;
		}
		setBusy(true);
		setError(null);
		try {
			queryClient.setQueryData(['me'], await api.me.update({ fullName: name }));
			router.replace('/');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<Header title={t('name.title')} subtitle={t('name.subtitle')} />
			<TextField
				testID="name-input"
				label={t('name.label')}
				value={name}
				onChangeText={setName}
				placeholder={t('name.placeholder')}
				autoComplete="name"
				textContentType="name"
				autoCapitalize="words"
				maxLength={60}
				autoFocus
				onSubmitEditing={() => void save()}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
			<Button
				testID="save-name"
				title={t('common.continue')}
				icon="arrow-forward"
				loading={busy}
				onPress={() => void save()}
			/>
		</Screen>
	);
}
