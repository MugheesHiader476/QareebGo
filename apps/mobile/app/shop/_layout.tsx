/**
 * Shop mode tabs. Until the shop is approved, the owner sees the "Open your shop" status screen
 * instead (checked with the server, not the login token).
 */
import { useQuery } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { api } from '@/api';
import { ModeTabs } from '@/components/mode';
import { SHOP_QUERY } from '@/shop/queries';
import { colors } from '@/theme';

export default function ShopLayout() {
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	if (shop.isPending) {
		return (
			<View style={{ flex: 1, justifyContent: 'center' }}>
				<ActivityIndicator color={colors.brand[600]} />
			</View>
		);
	}
	if (shop.data?.shop?.status !== 'ACTIVE') return <Redirect href="/shop-onboarding" />;
	return (
		<ModeTabs
			mode="shop"
			tabs={[
				{ name: 'orders', titleKey: 'tabs.orders', icon: 'notifications' },
				{ name: 'products', titleKey: 'tabs.products', icon: 'pricetags' },
				{ name: 'earnings', titleKey: 'tabs.earnings', icon: 'wallet' },
				{ name: 'settings', titleKey: 'tabs.shop', icon: 'storefront' },
				{ name: 'account', titleKey: 'tabs.account', icon: 'person-circle' },
			]}
		/>
	);
}
