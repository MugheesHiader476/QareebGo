/** Sticky "basket · N items · Rs X" bar at the bottom of browsing screens. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui';
import { useLang } from '@/i18n';
import { basketSummary, useBasket } from '@/state/basket';
import { colors, radius, space, touch } from '@/theme';

export function BasketBar() {
	const { t } = useLang();
	const lines = useBasket((s) => s.lines);
	const insets = useSafeAreaInsets();
	const { count, subtotalPaisa } = basketSummary(lines);
	if (count === 0) return null;
	return (
		<Pressable
			testID="basket-bar"
			accessibilityRole="button"
			onPress={() => router.push('/buyer/basket')}
			style={[styles.bar, { marginBottom: insets.bottom + space[3] }]}>
			<Ionicons name="basket" size={22} color={colors.ink.inverse} />
			<AppText weight="semibold" color={colors.ink.inverse} style={styles.flex}>
				{t('basket.items', { count })}
			</AppText>
			<AppText weight="bold" color={colors.ink.inverse}>
				{formatPKR(subtotalPaisa)}
			</AppText>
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
		borderRadius: radius.lg,
		backgroundColor: colors.brand[600],
	},
});
