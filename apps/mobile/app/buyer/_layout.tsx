import { ModeTabs } from '@/components/mode';
import { basketSummary, useBasket } from '@/state/basket';

export default function BuyerLayout() {
	const lines = useBasket((s) => s.lines);
	const count = basketSummary(lines).count;
	return (
		<ModeTabs
			mode="buyer"
			tabs={[
				{ name: 'home', titleKey: 'tabs.home', icon: 'home' },
				{ name: 'categories', titleKey: 'tabs.categories', icon: 'grid' },
				{ name: 'basket', titleKey: 'tabs.basket', icon: 'basket', badge: count },
				{ name: 'orders', titleKey: 'tabs.orders', icon: 'receipt' },
				{ name: 'account', titleKey: 'tabs.account', icon: 'person-circle' },
			]}
		/>
	);
}
