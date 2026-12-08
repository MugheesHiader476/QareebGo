/**
 * Decides where to go on start-up (docs/plan/10 §2, D-082):
 * language → welcome (buy / sell / deliver) → phone + password → (recovery code) → name → own area:
 *   buyer → delivery location → buyer home
 *   shop owner → shop application until approved → shop orders
 *   rider → rider application until approved → rider jobs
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
	if (!loggedIn) return <Redirect href="/onboarding/welcome" />;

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
	// SMS-era accounts must set a password first (D-089); no skip.
	if (!user.hasPassword) return <Redirect href="/onboarding/set-password" />;
	if (user.needsProfile) return <Redirect href="/onboarding/name" />;
	if (user.accountType === 'SHOP_OWNER')
		return user.capabilities.includes('shop:active') ? (
			<Redirect href="/shop/orders" />
		) : (
			<Redirect href="/shop-onboarding" />
		);
	if (user.accountType === 'RIDER')
		return user.capabilities.includes('rider:active') ? (
			<Redirect href="/rider/jobs" />
		) : (
			<Redirect href="/rider-onboarding" />
		);
	if (!user.defaultAddressId && !prefs.addressSkipped)
		return <Redirect href="/onboarding/location" />;
	return <Redirect href="/buyer/home" />;
}
