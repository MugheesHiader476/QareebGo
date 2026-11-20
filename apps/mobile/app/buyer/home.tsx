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
import { ModeBadge } from '@/components/mode';
import { AppText, Logo, Notice } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, radius, space, touch } from '@/theme';

export default function BuyerHome() {
	const { t, lang, rtl } = useLang();
	const user = useSession((s) => s.user);
	const { address, isPending: addressPending } = useDeliveryAddress();
	const home = useQuery({
		queryKey: ['home', address?.lat, address?.lng],
		queryFn: () => api.browse.home(address!.lat, address!.lng),
		enabled: Boolean(address),
	});
	const firstName = user?.fullName?.split(' ')[0];

	return (
		<SafeAreaView style={[styles.flex, { direction: rtl ? 'rtl' : 'ltr' }]} edges={['top']}>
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
					<ModeBadge mode="buyer" />
					<Logo size={40} />
				</View>
				<AppText variant="title" color={colors.ink.strong}>
					{firstName ? t('home.greeting', { name: firstName }) : t('home.greetingNoName')}
				</AppText>

				<Pressable
					accessibilityRole="button"
					onPress={() => router.push('/onboarding/location')}
					style={styles.address}>
					<Ionicons name="location" size={22} color={colors.brand[600]} />
					<View style={styles.flex}>
						<AppText variant="small" color={colors.ink.muted}>
							{t('home.deliverTo')}
						</AppText>
						<AppText weight="semibold" numberOfLines={1}>
							{address
								? `${address.landmarkText} · ${lang === 'ur' ? address.districtNameUr : address.districtNameEn}`
								: t('home.noAddress')}
						</AppText>
					</View>
					<Ionicons name="chevron-down" size={20} color={colors.ink.muted} />
				</Pressable>

				<Pressable
					testID="home-search"
					accessibilityRole="search"
					onPress={() => router.push('/browse/search')}
					style={styles.search}>
					<Ionicons name="search" size={20} color={colors.ink.subtle} />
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
							style={styles.sectionRow}>
							<AppText variant="heading" style={styles.flex}>
								{t('browse.categories')}
							</AppText>
							<Ionicons
								name={rtl ? 'chevron-back' : 'chevron-forward'}
								size={20}
								color={colors.ink.muted}
							/>
						</Pressable>

						<AppText variant="heading">{t('browse.nearbyShops')}</AppText>
						{home.data.shops.map((s) => (
							<ShopRow key={s.id} shop={s} />
						))}

						{home.data.popular.length > 0 ? (
							<>
								<AppText variant="heading">{t('browse.popular')}</AppText>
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
	content: { padding: space[4], gap: space[4], paddingBottom: space[8] },
	top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
	address: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		padding: space[3],
		borderRadius: radius.lg,
		backgroundColor: colors.surface.soft,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		borderRadius: radius.full,
		borderWidth: 1,
		borderColor: colors.surface.lineStrong,
	},
	sectionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: touch.min,
		paddingHorizontal: space[3],
		borderRadius: radius.lg,
		backgroundColor: colors.surface.tint,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
