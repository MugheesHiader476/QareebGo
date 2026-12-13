/**
 * Shop page — a storefront: who the shop is (name, rating, distance, hours) at a glance, then its
 * shelves (category chips → products), then what other buyers said.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR, pakistanDate } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ShopReviews } from '@/buyer/after-sales';
import { BasketBar } from '@/buyer/basket-bar';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { ProductList } from '@/buyer/product-list';
import { OpenBadge, formatDay, useLocalName } from '@/components/market';
import {
	AppText,
	Avatar,
	Chip,
	ChipRow,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
	Stars,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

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
	/** The holiday has started (an upcoming one does not hide "closed now"). */
	const holidayNow = !!s?.holiday && s.holiday.from <= pakistanDate(new Date());

	return (
		<View style={styles.flex}>
			<Screen>
				<Header title="" onBack={() => router.back()} />
				{shop.isPending ? <Skeleton rows={3} height={96} /> : null}
				{shop.isError ? <Notice tone="problem">{errorMessage(t, shop.error)}</Notice> : null}
				{s ? (
					<>
						<View style={[styles.hero]}>
							<View style={styles.heroTop}>
								<Avatar name={name(s)} size={64} />
								<View style={styles.flex}>
									<AppText variant="title" color={colors.ink.strong} numberOfLines={2}>
										{name(s)}
									</AppText>
									{s.shopType ? (
										<AppText variant="small" color={colors.ink.muted}>
											{s.shopType}
										</AppText>
									) : null}
								</View>
							</View>
							<View style={styles.facts}>
								<OpenBadge open={s.isOpenNow} />
								{s.ratingCount > 0 ? (
									<View style={styles.fact}>
										<Stars value={s.ratingAvg} />
										<AppText variant="small" weight="semibold" color={colors.ink.strong}>
											{`${s.ratingAvg.toFixed(1)} (${s.ratingCount})`}
										</AppText>
									</View>
								) : null}
								<View style={styles.fact}>
									<Ionicons name="navigate-outline" size={14} color={colors.ink.muted} />
									<AppText variant="small" color={colors.ink.muted}>
										{t('browse.away', { distance: formatDistance(s.distanceM) })}
									</AppText>
								</View>
							</View>
							<View style={styles.details}>
								{s.todaysHours ? (
									<Detail
										icon="time-outline"
										text={
											s.todaysHours === 'closed'
												? t('browse.closedToday')
												: t('browse.hoursToday', { hours: s.todaysHours })
										}
									/>
								) : null}
								{s.minOrderPaisa > 0 ? (
									<Detail
										icon="bag-handle-outline"
										text={t('browse.minOrder', { amount: formatPKR(s.minOrderPaisa) })}
									/>
								) : null}
								{s.landmarkText ? <Detail icon="location-outline" text={s.landmarkText} /> : null}
							</View>
						</View>

						{!s.deliversHere ? <Notice tone="problem">{t('browse.notDeliverHere')}</Notice> : null}
						{s.holiday ? (
							<Notice tone="info">
								{holidayNow
									? t('browse.holidayNow', { to: formatDay(s.holiday.to, lang) })
									: t('browse.holidaySoon', {
											from: formatDay(s.holiday.from, lang),
											to: formatDay(s.holiday.to, lang),
										})}
								{s.holiday.note ? `\n“${s.holiday.note}”` : ''}
							</Notice>
						) : null}
						{s.deliversHere && !s.isOpenNow && !holidayNow ? (
							<Notice tone="info">{t('browse.closedCanBrowse')}</Notice>
						) : null}

						<SectionHeader title={t('browse.allProducts')} />
						{s.categories.length > 1 ? (
							<ChipRow>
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
							</ChipRow>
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
						<ShopReviews shopId={s.id} />
					</>
				) : null}
			</Screen>
			<BasketBar />
		</View>
	);
}

function Detail({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
	return (
		<View style={styles.detail}>
			<Ionicons name={icon} size={18} color={colors.ink.muted} />
			<AppText color={colors.ink.DEFAULT} style={styles.flex}>
				{text}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	hero: {
		gap: space[4],
		padding: space[4],
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
		marginTop: -space[2],
	},
	heroTop: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
	facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
	fact: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	details: {
		gap: space[2],
		paddingTop: space[3],
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.surface.lineStrong,
	},
	detail: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
