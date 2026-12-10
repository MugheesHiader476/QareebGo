/** Items in one category from shops that deliver to the buyer. */
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BasketBar } from '@/buyer/basket-bar';
import { useDeliveryAddress } from '@/buyer/point';
import { ProductList } from '@/buyer/product-list';
import { EmptyState } from '@/components/market';
import { Header, Screen, Skeleton } from '@/components/ui';
import { useLang } from '@/i18n';

export default function CategoryScreen() {
	const { t } = useLang();
	const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
	const { address, isPending } = useDeliveryAddress();
	return (
		<View style={{ flex: 1 }}>
			<Screen>
				<Header title={title ?? t('tabs.categories')} onBack={() => router.back()} />
				{isPending ? <Skeleton rows={3} height={96} /> : null}
				{address ? (
					<ProductList addressId={address.id} lat={address.lat} lng={address.lng} categoryId={id} />
				) : null}
				{/* Items and prices depend on which shops deliver to you, so ask for the address here. */}
				{!isPending && !address ? (
					<EmptyState
						icon="location-outline"
						title={t('browse.addressTitle')}
						body={t('browse.addressBody')}
						action={{
							label: t('browse.setAddress'),
							onPress: () => router.push('/onboarding/location'),
						}}
					/>
				) : null}
			</Screen>
			<BasketBar />
		</View>
	);
}
