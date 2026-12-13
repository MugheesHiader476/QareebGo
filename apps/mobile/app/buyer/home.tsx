/**
 * Buyer home (docs/plan/10 §3.2; redesign D-090): brand + delivery address + inbox, search, then
 * either the one "add your address" step or the real nearby shops and popular items. No greeting
 * banner — the first screen is for finding things. Every state is its own message: address list
 * failed, no address yet, home failed (incl. outside the service area), no shops, shops.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { departmentIcon } from '@/buyer/departments';
import { useDeliveryAddress } from '@/buyer/point';
import { ShopAgainCard } from '@/buyer/shop-again';
import { BuyProductCard, EmptyState, ShopRow } from '@/components/market';
import {
	AppText,
	Button,
	HeaderBand,
	IconButton,
	Logo,
	Notice,
	SectionHeader,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space, touch } from '@/theme';

export default function BuyerHome() {
	const { t, lang, rtl } = useLang();
	const {
		address,
		isPending: addressPending,
		error: addressError,
		refetch: refetchAddresses,
	} = useDeliveryAddress();
	const queryClient = useQueryClient();
	const home = useQuery({
		queryKey: ['home', address?.id],
		queryFn: () => api.browse.home(address!.lat, address!.lng),
		enabled: Boolean(address),
	});
	const departments = useQuery({
		queryKey: ['categories', address?.districtId ?? null],
		queryFn: () => api.catalog.categories(address?.districtId),
		enabled: Boolean(address),
	});
	const deptList = (departments.data?.items ?? []).filter(
		(c) => c.level === 1 && c.productCount > 0,
	);
	const needsAddress = !addressPending && !addressError && !address;

	return (
		<SafeAreaView
			style={[styles.flex, styles.bg, { direction: rtl ? 'rtl' : 'ltr' }]}
			edges={['left', 'right']}>
			<HeaderBand>
				<View style={styles.top}>
					<View style={styles.logoWell}>
						<Logo size={26} />
					</View>
					<Pressable
						testID="home-address"
						accessibilityRole="button"
						accessibilityHint={t('home.deliverTo')}
						onPress={() => router.push('/onboarding/location')}
						style={({ pressed }) => [styles.address, pressed && styles.bandPressed]}>
						<AppText variant="small" color={colors.deep.muted}>
							{t('home.deliverTo')}
						</AppText>
						<View style={styles.addressLine}>
							<AppText
								weight="semibold"
								color={colors.ink.inverse}
								numberOfLines={1}
								style={styles.shrink}>
								{address
									? `${address.landmarkText} · ${lang === 'ur' ? address.districtNameUr : address.districtNameEn}`
									: t('home.noAddress')}
							</AppText>
							<Ionicons name="chevron-down" size={16} color={colors.ink.inverse} />
						</View>
					</Pressable>
					<IconButton
						inverse
						icon="notifications-outline"
						label={t('account.notifications')}
						onPress={() => router.push('/inbox')}
					/>
				</View>
				<Pressable
					testID="home-search"
					accessibilityRole="search"
					accessibilityLabel={t('home.search')}
					onPress={() => router.push('/browse/search')}
					style={({ pressed }) => [styles.search, pressed && styles.searchPressed]}>
					<Ionicons name="search" size={20} color={colors.brand[800]} />
					<AppText color={colors.ink.subtle} numberOfLines={1} style={styles.shrink}>
						{t('home.search')}
					</AppText>
				</Pressable>
				<View style={styles.cod}>
					<View style={styles.codMark}>
						<Ionicons name="cash-outline" size={14} color={colors.saffron.on} />
					</View>
					<AppText variant="small" color={colors.deep.muted} style={styles.shrink}>
						{t('checkout.cod')}
					</AppText>
				</View>
			</HeaderBand>
			<ScrollView
				contentContainerStyle={styles.content}
				keyboardShouldPersistTaps="handled"
				refreshControl={
					<RefreshControl
						refreshing={home.isRefetching}
						onRefresh={() => {
							void queryClient.invalidateQueries({ queryKey: ['shop-again'] });
							void (address ? home.refetch() : refetchAddresses());
						}}
						colors={[colors.brand[600]]}
					/>
				}>
				{addressPending ? <Skeleton rows={3} height={76} /> : null}

				{addressError ? (
					<>
						<Notice tone="problem">{errorMessage(t, addressError)}</Notice>
						<Button
							kind="secondary"
							icon="refresh"
							title={t('common.retry')}
							onPress={() => void refetchAddresses()}
						/>
					</>
				) : null}

				{needsAddress ? (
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

				{address && home.isPending ? <Skeleton rows={3} height={76} /> : null}
				{address && home.isError ? (
					<>
						<Notice tone="problem">{errorMessage(t, home.error)}</Notice>
						<Button
							kind="secondary"
							icon="refresh"
							title={t('common.retry')}
							onPress={() => void home.refetch()}
						/>
					</>
				) : null}

				{home.data && home.data.shops.length === 0 ? (
					<EmptyState
						icon="storefront-outline"
						title={t('browse.noShopsTitle')}
						body={t('browse.noShopsBody')}
					/>
				) : null}

				{home.data && home.data.shops.length > 0 ? (
					<>
						{deptList.length > 0 ? (
							<>
								<SectionHeader
									title={t('home.departments')}
									action={{
										label: t('home.seeAll'),
										onPress: () => router.push('/buyer/categories'),
									}}
								/>
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.depts}
									style={styles.deptScroller}>
									{deptList.map((d) => (
										<Pressable
											key={d.id}
											accessibilityRole="button"
											onPress={() =>
												router.push({
													pathname: '/buyer/categories',
													params: { open: d.id, at: String(Date.now()) },
												})
											}
											style={({ pressed }) => [styles.dept, pressed && styles.pressed]}>
											<View style={styles.deptIcon}>
												<Ionicons
													name={departmentIcon(d.slug)}
													size={26}
													color={colors.brand[800]}
												/>
											</View>
											<AppText variant="small" weight="semibold" center numberOfLines={2}>
												{lang === 'ur' ? d.nameUr : d.nameEn}
											</AppText>
										</Pressable>
									))}
								</ScrollView>
							</>
						) : null}

						<ShopAgainCard />

						<SectionHeader title={t('browse.nearbyShops')} />
						<View style={styles.list}>
							{home.data.shops.map((s) => (
								<ShopRow key={s.id} shop={s} />
							))}
						</View>

						{home.data.popular.length > 0 ? (
							<>
								<SectionHeader title={t('browse.popular')} />
								<View style={styles.grid}>
									{home.data.popular.map((p) => (
										<BuyProductCard key={p.id} product={p} />
									))}
								</View>
							</>
						) : null}
					</>
				) : null}
			</ScrollView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	shrink: { flexShrink: 1 },
	bg: { backgroundColor: colors.surface.soft },
	pressed: { backgroundColor: colors.surface.tint },
	content: {
		paddingHorizontal: space[4],
		paddingTop: space[4],
		paddingBottom: space[10],
		gap: space[4],
	},
	top: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	address: {
		flex: 1,
		minHeight: touch.min,
		justifyContent: 'center',
		borderRadius: radius.md,
		paddingHorizontal: space[1],
	},
	addressLine: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: 52,
		paddingHorizontal: space[4],
		borderRadius: radius.control,
		backgroundColor: colors.surface.DEFAULT,
	},
	searchPressed: { backgroundColor: colors.surface.tint },
	bandPressed: { backgroundColor: colors.deep.soft },
	logoWell: {
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: colors.surface.DEFAULT,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cod: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
	codMark: {
		width: 22,
		height: 22,
		borderRadius: 11,
		backgroundColor: colors.saffron.DEFAULT,
		alignItems: 'center',
		justifyContent: 'center',
	},
	deptScroller: { marginHorizontal: -space[4] },
	depts: { paddingHorizontal: space[4], gap: space[3] },
	dept: {
		width: 84,
		alignItems: 'center',
		gap: space[2],
		paddingVertical: space[1],
		borderRadius: radius.control,
	},
	deptIcon: {
		width: 64,
		height: 64,
		borderRadius: 32,
		backgroundColor: colors.surface.tint,
		alignItems: 'center',
		justifyContent: 'center',
	},
	list: { gap: space[2] },
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
