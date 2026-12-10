/** Sticky "basket · N items · Rs X" bar at the bottom of browsing screens. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui';
import { useLang } from '@/i18n';
import { basketSummary, useBasket } from '@/state/basket';
import { colors, shadow, space, touch } from '@/theme';

export function BasketBar() {
	const { t, rtl } = useLang();
	const lines = useBasket((s) => s.lines);
	const insets = useSafeAreaInsets();
	const { count, subtotalPaisa } = basketSummary(lines);
	if (count === 0) return null;
	return (
		<Pressable
			testID="basket-bar"
			accessibilityRole="button"
			onPress={() => router.push('/buyer/basket')}
			style={({ pressed }) => [
				styles.bar,
				{ marginBottom: insets.bottom + space[3] },
				pressed && { opacity: 0.92 },
			]}>
			<View style={styles.count}>
				<AppText variant="small" weight="bold" color={colors.saffron.on}>
					{String(count)}
				</AppText>
			</View>
			<AppText weight="bold" color={colors.ink.inverse} style={styles.flex}>
				{t('basket.view')}
			</AppText>
			<AppText weight="bold" color={colors.ink.inverse}>
				{formatPKR(subtotalPaisa)}
			</AppText>
			<Ionicons name={rtl ? 'arrow-back' : 'arrow-forward'} size={18} color={colors.ink.inverse} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	bar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		marginHorizontal: space[4],
		paddingHorizontal: space[4],
		borderRadius: 18,
		backgroundColor: colors.deep.DEFAULT,
		...shadow.raised,
	},
	count: {
		minWidth: 28,
		height: 28,
		borderRadius: 14,
		paddingHorizontal: 6,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.saffron.DEFAULT,
	},
});
