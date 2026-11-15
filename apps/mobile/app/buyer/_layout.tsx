import { ModeTabs } from '@/components/mode';

export default function BuyerLayout() {
	return (
		<ModeTabs
			mode="buyer"
			tabs={[
				{ name: 'home', titleKey: 'tabs.home', icon: 'home' },
				{ name: 'categories', titleKey: 'tabs.categories', icon: 'grid' },
				{ name: 'basket', titleKey: 'tabs.basket', icon: 'basket' },
				{ name: 'orders', titleKey: 'tabs.orders', icon: 'receipt' },
				{ name: 'account', titleKey: 'tabs.account', icon: 'person-circle' },
			]}
		/>
	);
}
