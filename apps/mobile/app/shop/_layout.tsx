/**
 * Shop mode tabs. Until the shop is approved, the owner sees the "Open your shop" status screen
 * instead (checked with the server, not the login token). A shop paused by staff keeps its tabs with
 * a notice on Orders, so running orders can still be finished (D-113).
 */
import { useQuery } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { api } from '@/api';
import { useBatteryGuideOnce } from '@/battery/use-guide-once';
import { ModeTabs } from '@/components/mode';
import { Button, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useRingForWaitingOrders } from '@/shop/new-orders';
import { SHOP_QUERY } from '@/shop/queries';
import { useStockSync } from '@/shop/stock-sync';
import { colors } from '@/theme';

export default function ShopLayout() {
	const { t } = useLang();
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	if (shop.isPending) {
		return (
			<View style={{ flex: 1, justifyContent: 'center' }}>
				<ActivityIndicator color={colors.brand[600]} />
			</View>
		);
	}
	// No internet: offer a retry instead of sending an approved shop to the sign-up screen.
	if (shop.isError) {
		return (
			<Screen scroll={false} style={{ justifyContent: 'center' }}>
				<Notice tone="problem">{errorMessage(t, shop.error)}</Notice>
				<Button title={t('common.retry')} icon="refresh" onPress={() => void shop.refetch()} />
			</Screen>
		);
	}
	// A shop paused by staff keeps its tabs so running orders can be finished (D-113).
	const status = shop.data?.shop?.status;
	if (status !== 'ACTIVE' && status !== 'SUSPENDED') return <Redirect href="/shop-onboarding" />;
	return <ActiveShopTabs />;
}

function ActiveShopTabs() {
	useRingForWaitingOrders();
	useStockSync();
	useBatteryGuideOnce('shop', true);
	return (
		<ModeTabs
			mode="shop"
			tabs={[
				{ name: 'orders', titleKey: 'tabs.orders', icon: 'notifications' },
				{ name: 'products', titleKey: 'tabs.products', icon: 'pricetags' },
				{ name: 'earnings', titleKey: 'money.title', icon: 'wallet' },
				{ name: 'settings', titleKey: 'tabs.shop', icon: 'storefront' },
				{ name: 'account', titleKey: 'tabs.account', icon: 'person-circle' },
			]}
		/>
	);
}
