/**
 * Decides where to go on start-up (docs/plan/10 §2 onboarding order):
 * language → phone → code → name → location → the current mode's home.
 */
import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { AppText, Button, Logo, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useMe } from '@/hooks/use-me';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

export default function Gate() {
	const { t } = useLang();
	const prefs = useSession((s) => s.prefs);
	const loggedIn = useSession((s) => s.loggedIn);
	const me = useMe();

	if (!prefs.lang) return <Redirect href="/onboarding/language" />;
	if (!loggedIn) return <Redirect href="/onboarding/phone" />;

	if (me.isPending) {
		return (
			<Screen scroll={false} style={{ justifyContent: 'center' }}>
				<Logo />
				<ActivityIndicator color={colors.brand[600]} />
			</Screen>
		);
	}
	if (me.isError || !me.data) {
		return (
			<Screen scroll={false} style={{ justifyContent: 'center' }}>
				<Logo />
				<AppText center>{errorMessage(t, me.error)}</AppText>
				<View>
					<Button title={t('common.retry')} icon="refresh" onPress={() => void me.refetch()} />
				</View>
			</Screen>
		);
	}

	const user = me.data;
	if (user.needsProfile) return <Redirect href="/onboarding/name" />;
	if (!user.defaultAddressId && !prefs.addressSkipped)
		return <Redirect href="/onboarding/location" />;

	const mode =
		prefs.mode === 'shop' && user.roles.includes('SHOP_OWNER')
			? 'shop'
			: prefs.mode === 'rider' && user.roles.includes('RIDER')
				? 'rider'
				: 'buyer';
	if (mode === 'shop') return <Redirect href="/shop/orders" />;
	if (mode === 'rider') return <Redirect href="/rider/jobs" />;
	return <Redirect href="/buyer/home" />;
}
