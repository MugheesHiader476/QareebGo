import { ModeTabs } from '@/components/mode';

export default function ShopLayout() {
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
