/** Buyer home (shell for M1): greeting, delivery address, search bar, "shops coming soon". */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ModeBadge } from '@/components/mode';
import { AppText, Card, Logo, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, radius, space, touch } from '@/theme';

export default function BuyerHome() {
	const { t, lang } = useLang();
	const user = useSession((s) => s.user);
	const addresses = useQuery({ queryKey: ['addresses'], queryFn: () => api.addresses.list() });
	const address = addresses.data?.find((a) => a.isDefault);
	const firstName = user?.fullName?.split(' ')[0];

	return (
		<Screen>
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

			<View style={styles.search} accessibilityRole="search">
				<Ionicons name="search" size={20} color={colors.ink.subtle} />
				<AppText color={colors.ink.subtle}>{t('home.search')}</AppText>
			</View>

			<Card style={styles.empty}>
				<Ionicons name="storefront-outline" size={48} color={colors.brand[400]} />
				<AppText variant="heading" center>
					{t('home.emptyTitle')}
				</AppText>
				<AppText center color={colors.ink.muted}>
					{t('home.emptyBody')}
				</AppText>
			</Card>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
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
	empty: { alignItems: 'center', paddingVertical: space[8], gap: space[3] },
});
