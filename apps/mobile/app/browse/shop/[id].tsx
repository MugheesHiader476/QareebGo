/** Shop page: open/closed, today's hours, delivery range, category chips and items. */
import { formatPKR } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ShopReviews } from '@/buyer/after-sales';
import { BasketBar } from '@/buyer/basket-bar';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { ProductList } from '@/buyer/product-list';
import { OpenBadge, useLocalName } from '@/components/market';
import { AppText, Card, Chip, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, space } from '@/theme';

export default function ShopScreen() {
	const { t, lang } = useLang();
	const name = useLocalName();
	const { id } = useLocalSearchParams<{ id: string }>();
	const { address } = useDeliveryAddress();
	const [categoryId, setCategoryId] = useState<string | undefined>(undefined);
	const shop = useQuery({
		queryKey: ['browse', 'shop', id, address?.id],
		queryFn: () => api.browse.shop(id, address!.lat, address!.lng),
		enabled: Boolean(address && id),
	});
	const s = shop.data;

	return (
		<View style={styles.flex}>
			<Screen>
				<Header title={s ? name(s) : ''} onBack={() => router.back()} />
				{shop.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
				{shop.isError ? <Notice tone="problem">{errorMessage(t, shop.error)}</Notice> : null}
				{s ? (
					<>
						<Card style={styles.info}>
							<View style={styles.row}>
								<OpenBadge open={s.isOpenNow} />
								<AppText variant="small" color={colors.ink.muted}>
									{t('browse.away', { distance: formatDistance(s.distanceM) })}
								</AppText>
							</View>
							{s.todaysHours ? (
								<AppText color={colors.ink.muted}>
									{s.todaysHours === 'closed'
										? t('browse.closedToday')
										: t('browse.hoursToday', { hours: s.todaysHours })}
								</AppText>
							) : null}
							{s.minOrderPaisa > 0 ? (
								<AppText color={colors.ink.muted}>
									{t('browse.minOrder', { amount: formatPKR(s.minOrderPaisa) })}
								</AppText>
							) : null}
							{s.landmarkText ? <AppText color={colors.ink.muted}>{s.landmarkText}</AppText> : null}
						</Card>
						<ShopReviews shopId={s.id} />
						{!s.deliversHere ? <Notice tone="problem">{t('browse.notDeliverHere')}</Notice> : null}
						{s.deliversHere && !s.isOpenNow ? (
							<Notice tone="info">{t('browse.closedCanBrowse')}</Notice>
						) : null}
						{s.categories.length > 1 ? (
							<View style={styles.chips}>
								<Chip
									label={t('browse.allProducts')}
									selected={!categoryId}
									onPress={() => setCategoryId(undefined)}
								/>
								{s.categories.map((c) => (
									<Chip
										key={c.id}
										label={lang === 'ur' ? c.nameUr : c.nameEn}
										selected={categoryId === c.id}
										onPress={() => setCategoryId(c.id)}
									/>
								))}
							</View>
						) : null}
						{address ? (
							<ProductList
								addressId={address.id}
								lat={address.lat}
								lng={address.lng}
								shopId={s.id}
								{...(categoryId ? { categoryId } : {})}
							/>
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
	info: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
