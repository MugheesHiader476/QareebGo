/** Items in one category from shops that deliver to the buyer. */
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BasketBar } from '@/buyer/basket-bar';
import { useDeliveryAddress } from '@/buyer/point';
import { ProductList } from '@/buyer/product-list';
import { Header, Screen } from '@/components/ui';
import { useLang } from '@/i18n';

export default function CategoryScreen() {
	const { t } = useLang();
	const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
	const { address } = useDeliveryAddress();
	return (
		<View style={{ flex: 1 }}>
			<Screen>
				<Header title={title ?? t('tabs.categories')} onBack={() => router.back()} />
				{address ? (
					<ProductList addressId={address.id} lat={address.lat} lng={address.lng} categoryId={id} />
				) : null}
			</Screen>
			<BasketBar />
		</View>
	);
}
