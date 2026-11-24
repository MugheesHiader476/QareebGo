/** Round "my account" button for screens outside the tabs (pending shop / rider applications). */
import { router } from 'expo-router';
import { useLang } from '@/i18n';
import { IconButton } from './ui';

export function AccountButton() {
	const { t } = useLang();
	return (
		<IconButton
			icon="person-circle-outline"
			label={t('account.title')}
			onPress={() => router.push('/account')}
		/>
	);
}
