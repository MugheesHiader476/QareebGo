/**
 * Buyer home (docs/plan/10 §3.2): delivery address, search, category shortcuts, nearby shops
 * (open first) and popular items from open shops nearby.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
	ActivityIndicator,
	Pressable,
	RefreshControl,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { useDeliveryAddress } from '@/buyer/point';
import { BuyProductCard, EmptyState, ShopRow } from '@/components/market';
import { AppText, IconButton, Logo, Notice, SectionHeader } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, shadow, space, touch } from '@/theme';

export default function BuyerHome() {
	const { t, lang, rtl } = useLang();
	const user = useSession((s) => s.user);
	const { address, isPending: addressPending } = useDeliveryAddress();
	const home = useQuery({
		queryKey: ['home', address?.id],
		queryFn: () => api.browse.home(address!.lat, address!.lng),
		enabled: Boolean(address),
	});
	const firstName = user?.fullName?.split(' ')[0];

	return (
		<SafeAreaView
			style={[styles.flex, styles.bg, { direction: rtl ? 'rtl' : 'ltr' }]}
			edges={['top']}>
			<ScrollView
				contentContainerStyle={styles.content}
				refreshControl={
					<RefreshControl
						refreshing={home.isRefetching}
						onRefresh={() => void home.refetch()}
						colors={[colors.brand[600]]}
					/>
				}>
				<View style={styles.top}>
					<Logo size={36} />
					<Pressable
						accessibilityRole="button"
						onPress={() => router.push('/onboarding/location')}
						style={styles.address}>
						<AppText variant="small" color={colors.ink.muted}>
							{t('home.deliverTo')}
						</AppText>
						<View style={styles.addressLine}>
							<Ionicons name="location" size={16} color={colors.brand[600]} />
							<AppText weight="bold" numberOfLines={1} style={styles.shrink}>
								{address
									? `${address.landmarkText} · ${lang === 'ur' ? address.districtNameUr : address.districtNameEn}`
									: t('home.noAddress')}
							</AppText>
							<Ionicons name="chevron-down" size={16} color={colors.ink.strong} />
						</View>
					</Pressable>
					<IconButton
						icon="notifications-outline"
						label={t('account.notifications')}
						onPress={() => router.push('/inbox')}
					/>
				</View>

				<View style={styles.hero}>
					<View style={styles.flex}>
						<AppText variant="title" color={colors.ink.inverse}>
							{firstName ? t('home.greeting', { name: firstName }) : t('home.greetingNoName')}
						</AppText>
						<AppText color={colors.brand[100]}>{t('home.tagline')}</AppText>
					</View>
					<Ionicons name="bicycle" size={56} color="rgba(255,255,255,0.28)" />
				</View>

				<Pressable
					testID="home-search"
					accessibilityRole="search"
					onPress={() => router.push('/browse/search')}
					style={[styles.search, shadow.raised]}>
					<Ionicons name="search" size={20} color={colors.brand[600]} />
					<AppText color={colors.ink.subtle}>{t('home.search')}</AppText>
				</Pressable>

				{!addressPending && !address ? (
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

				{home.isPending && address ? <ActivityIndicator color={colors.brand[600]} /> : null}
				{home.isError ? <Notice tone="problem">{errorMessage(t, home.error)}</Notice> : null}

				{home.data && home.data.shops.length === 0 ? (
					<EmptyState
						icon="storefront-outline"
						title={t('browse.noShopsTitle')}
						body={t('browse.noShopsBody')}
					/>
				) : null}

				{home.data && home.data.shops.length > 0 ? (
					<>
						<Pressable
							accessibilityRole="button"
							onPress={() => router.push('/buyer/categories')}
							style={({ pressed }) => [
								styles.categories,
								shadow.card,
								pressed && { opacity: 0.9 },
							]}>
							<View style={styles.categoriesIcon}>
								<Ionicons name="grid-outline" size={22} color={colors.brand[700]} />
							</View>
							<View style={styles.flex}>
								<AppText weight="bold" color={colors.ink.strong}>
									{t('browse.categories')}
								</AppText>
								<AppText variant="small" color={colors.ink.muted}>
									{t('home.categoriesHint')}
								</AppText>
							</View>
							<Ionicons
								name={rtl ? 'chevron-back' : 'chevron-forward'}
								size={20}
								color={colors.ink.muted}
							/>
						</Pressable>

						<SectionHeader title={t('browse.nearbyShops')} />
						{home.data.shops.map((s) => (
							<ShopRow key={s.id} shop={s} />
						))}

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
	content: { padding: space[4], gap: space[4], paddingBottom: space[10] },
	top: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	address: { flex: 1, minHeight: touch.min, justifyContent: 'center' },
	addressLine: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	hero: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[5],
		paddingBottom: space[10],
		borderRadius: 22,
		backgroundColor: colors.brand[600],
	},
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		borderRadius: 16,
		backgroundColor: colors.surface.DEFAULT,
		marginTop: -space[8],
		marginHorizontal: space[3],
	},
	categories: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		borderRadius: 18,
		backgroundColor: colors.surface.DEFAULT,
	},
	categoriesIcon: {
		width: 44,
		height: 44,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
