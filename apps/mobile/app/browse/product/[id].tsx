/**
 * Product page — the photo first, then price and what it is, the shop it comes from, and the
 * "add to basket" action always in reach at the bottom.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
} from 'react-native';
import { api } from '@/api';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { BuyProductCard, OpenBadge, useLocalName } from '@/components/market';
import {
	ActionBar,
	AppText,
	Avatar,
	Button,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
	Stepper,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useBasket, useBasketQuantity } from '@/state/basket';
import { useDataSaver } from '@/state/data-saver';
import { colors, radius, space } from '@/theme';

export default function ProductScreen() {
	const { t, lang, rtl } = useLang();
	const name = useLocalName();
	const { width } = useWindowDimensions();
	const { id } = useLocalSearchParams<{ id: string }>();
	const { address } = useDeliveryAddress();
	const [page, setPage] = useState(0);
	// Save data (D-107): one photo until the buyer asks for the rest.
	const saveData = useDataSaver((st) => st.on);
	const [allPhotos, setAllPhotos] = useState(false);
	const product = useQuery({
		queryKey: ['browse', 'product', id, address?.id],
		queryFn: () => api.browse.product(id, address!.lat, address!.lng),
		enabled: Boolean(address && id),
	});
	const quantity = useBasketQuantity(id);
	const setQuantity = useBasket((s) => s.setQuantity);
	const p = product.data;
	const photos = p ? (saveData && !allPhotos ? p.images.slice(0, 1) : p.images) : [];
	const photoWidth = width - space[4] * 2;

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
	const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
		setPage(Math.round(e.nativeEvent.contentOffset.x / photoWidth));

	return (
		<View style={styles.flex}>
			<Screen>
				<Header title="" onBack={() => router.back()} />
				{product.isPending ? <Skeleton rows={2} height={160} /> : null}
				{product.isError ? <Notice tone="problem">{errorMessage(t, product.error)}</Notice> : null}
				{p ? (
					<>
						<View style={[styles.gallery, { height: photoWidth * 0.8 }]}>
							{p.images.length > 0 ? (
								<ScrollView
									horizontal
									pagingEnabled
									showsHorizontalScrollIndicator={false}
									onMomentumScrollEnd={onScroll}>
									{photos.map((uri) => (
										<Image
											key={uri}
											source={{ uri }}
											style={{ width: photoWidth, height: photoWidth * 0.8 }}
											contentFit="cover"
											transition={150}
										/>
									))}
								</ScrollView>
							) : (
								<View style={styles.noPhoto}>
									<Ionicons name="image-outline" size={48} color={colors.ink.subtle} />
								</View>
							)}
							{photos.length > 1 ? (
								<View style={styles.dots}>
									{photos.map((uri, i) => (
										<View key={uri} style={[styles.dot, i === page && styles.dotOn]} />
									))}
								</View>
							) : null}
						</View>

						{photos.length < p.images.length ? (
							<Button
								kind="secondary"
								compact
								icon="images-outline"
								title={t('browse.showAllPhotos', { count: p.images.length })}
								onPress={() => setAllPhotos(true)}
							/>
						) : null}
						<View style={styles.info}>
							<AppText variant="small" weight="semibold" color={colors.brand[700]}>
								{lang === 'ur' ? p.categoryNameUr : p.categoryNameEn}
							</AppText>
							<AppText variant="title" color={colors.ink.strong}>
								{name(p)}
							</AppText>
							<View style={styles.priceRow}>
								<AppText variant="heading" color={colors.ink.strong}>
									{formatPKR(p.pricePaisa)}
								</AppText>
								{p.compareAtPaisa ? (
									<AppText color={colors.ink.subtle} style={styles.strike}>
										{formatPKR(p.compareAtPaisa)}
									</AppText>
								) : null}
								{p.unitLabel ? (
									<AppText color={colors.ink.muted}>{`/ ${p.unitLabel}`}</AppText>
								) : null}
							</View>
							{p.description ? <AppText color={colors.ink.DEFAULT}>{p.description}</AppText> : null}
						</View>

						<Pressable
							accessibilityRole="button"
							onPress={() =>
								router.push({ pathname: '/browse/shop/[id]', params: { id: p.shop.id } })
							}
							style={({ pressed }) => [styles.shop, pressed && { opacity: 0.88 }]}>
							<Avatar name={name(p.shop)} size={44} />
							<View style={styles.flex}>
								<AppText weight="bold" color={colors.ink.strong} numberOfLines={1}>
									{name(p.shop)}
								</AppText>
								<AppText variant="small" color={colors.ink.muted}>
									{[
										t('browse.away', { distance: formatDistance(p.shop.distanceM) }),
										p.shop.ratingCount > 0
											? `★ ${p.shop.ratingAvg.toFixed(1)} (${p.shop.ratingCount})`
											: null,
									]
										.filter(Boolean)
										.join(' · ')}
								</AppText>
							</View>
							<OpenBadge open={p.shop.isOpenNow} />
							<Ionicons
								name={rtl ? 'chevron-back' : 'chevron-forward'}
								size={18}
								color={colors.ink.subtle}
							/>
						</Pressable>

						{p.similar.length > 0 ? (
							<>
								<SectionHeader title={t('browse.similar')} />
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
			{p ? (
				<ActionBar>
					<View style={styles.flex}>
						<AppText variant="small" color={colors.ink.muted}>
							{quantity > 0 ? t('basket.items', { count: quantity }) : t('browse.price')}
						</AppText>
						<AppText variant="heading" color={colors.ink.strong}>
							{formatPKR(p.pricePaisa * Math.max(1, quantity))}
						</AppText>
					</View>
					{!p.inStock ? (
						<View style={styles.flex}>
							<Notice tone="problem">{t('browse.outOfStock')}</Notice>
						</View>
					) : quantity > 0 ? (
						<View style={styles.stepper}>
							<Stepper value={quantity} onChange={change} />
						</View>
					) : (
						<View style={styles.flex}>
							<Button
								testID="add-to-basket"
								icon="bag-add-outline"
								title={t('browse.add')}
								onPress={() => change(1)}
							/>
						</View>
					)}
				</ActionBar>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gallery: {
		borderRadius: radius.card,
		overflow: 'hidden',
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
		marginTop: -space[2],
	},
	noPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
	dots: {
		position: 'absolute',
		bottom: space[3],
		alignSelf: 'center',
		flexDirection: 'row',
		gap: 6,
		paddingHorizontal: space[2],
		paddingVertical: 6,
		borderRadius: 99,
		backgroundColor: 'rgba(20,27,23,0.35)',
	},
	dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' },
	dotOn: { width: 16, backgroundColor: '#ffffff' },
	info: { gap: space[1] },
	priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[2], flexWrap: 'wrap' },
	strike: { textDecorationLine: 'line-through' },
	shop: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	stepper: { width: 160 },
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
