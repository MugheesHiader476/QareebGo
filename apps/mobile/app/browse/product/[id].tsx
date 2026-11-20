/** Product page: photos, price, shop, add to basket, similar items nearby. */
import { formatPKR } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { BasketBar } from '@/buyer/basket-bar';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { BuyProductCard, OpenBadge, useLocalName } from '@/components/market';
import { AppText, Button, Header, Notice, Screen, Stepper } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useBasket, useBasketQuantity } from '@/state/basket';
import { colors, radius, space } from '@/theme';

export default function ProductScreen() {
	const { t, lang } = useLang();
	const name = useLocalName();
	const { id } = useLocalSearchParams<{ id: string }>();
	const { address } = useDeliveryAddress();
	const product = useQuery({
		queryKey: ['browse', 'product', id, address?.lat, address?.lng],
		queryFn: () => api.browse.product(id, address!.lat, address!.lng),
		enabled: Boolean(address && id),
	});
	const quantity = useBasketQuantity(id);
	const setQuantity = useBasket((s) => s.setQuantity);
	const p = product.data;

	const change = (next: number) => {
		if (!p) return;
		setQuantity(
			{
				productId: p.id,
				name: p.name,
				nameUr: p.nameUr,
				unitLabel: p.unitLabel,
				pricePaisa: p.pricePaisa,
				thumbUrl: p.thumbUrl,
				shop: { id: p.shop.id, name: p.shop.name, nameUr: p.shop.nameUr },
			},
			next,
		);
	};

	return (
		<View style={styles.flex}>
			<Screen>
				<Header title={p ? name(p) : ''} onBack={() => router.back()} />
				{product.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
				{product.isError ? <Notice tone="problem">{errorMessage(t, product.error)}</Notice> : null}
				{p ? (
					<>
						{p.images.length > 0 ? (
							<ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
								{p.images.map((uri) => (
									<Image key={uri} source={{ uri }} style={styles.photo} contentFit="cover" />
								))}
							</ScrollView>
						) : null}
						<View style={styles.priceRow}>
							<AppText variant="title" color={colors.brand[700]}>
								{formatPKR(p.pricePaisa)}
							</AppText>
							{p.compareAtPaisa ? (
								<AppText color={colors.ink.muted} style={styles.strike}>
									{formatPKR(p.compareAtPaisa)}
								</AppText>
							) : null}
							{p.unitLabel ? <AppText color={colors.ink.muted}>{p.unitLabel}</AppText> : null}
						</View>
						<AppText variant="small" color={colors.ink.muted}>
							{lang === 'ur' ? p.categoryNameUr : p.categoryNameEn}
						</AppText>
						{p.description ? <AppText>{p.description}</AppText> : null}

						<Pressable
							accessibilityRole="button"
							onPress={() =>
								router.push({ pathname: '/browse/shop/[id]', params: { id: p.shop.id } })
							}
							style={styles.shop}>
							<View style={styles.flex}>
								<AppText weight="semibold">{t('browse.from', { shop: name(p.shop) })}</AppText>
								<AppText variant="small" color={colors.ink.muted}>
									{t('browse.away', { distance: formatDistance(p.shop.distanceM) })}
								</AppText>
							</View>
							<OpenBadge open={p.shop.isOpenNow} />
						</Pressable>

						{!p.inStock ? (
							<Notice tone="problem">{t('browse.outOfStock')}</Notice>
						) : quantity > 0 ? (
							<Stepper value={quantity} onChange={change} />
						) : (
							<Button
								testID="add-to-basket"
								icon="add"
								title={t('browse.add')}
								onPress={() => change(1)}
							/>
						)}

						{p.similar.length > 0 ? (
							<>
								<AppText variant="heading">{t('browse.similar')}</AppText>
								<View style={styles.grid}>
									{p.similar.map((s) => (
										<BuyProductCard key={s.id} product={s} />
									))}
								</View>
							</>
						) : null}
					</>
				) : null}
			</Screen>
			<BasketBar />
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	photo: { width: 320, height: 240, borderRadius: radius.lg, marginEnd: space[3] },
	priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[3], flexWrap: 'wrap' },
	strike: { textDecorationLine: 'line-through' },
	shop: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
