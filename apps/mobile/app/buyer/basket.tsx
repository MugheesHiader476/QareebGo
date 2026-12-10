/**
 * Buyer → Basket: what you are buying and from which shop, quantities, and the total with
 * "Checkout" always visible at the bottom.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { EmptyState, MoneyRow, useLocalName } from '@/components/market';
import {
	ActionBar,
	AppText,
	Avatar,
	Button,
	Card,
	Divider,
	Header,
	Screen,
	Stepper,
} from '@/components/ui';
import { useLang } from '@/i18n';
import { basketSummary, useBasket } from '@/state/basket';
import { colors, radius, space } from '@/theme';

export default function BasketScreen() {
	const { t } = useLang();
	const name = useLocalName();
	const { shop, lines, setQuantity, clear } = useBasket();
	const { count, subtotalPaisa } = basketSummary(lines);

	if (!shop || lines.length === 0) {
		return (
			<Screen>
				<Header title={t('basket.title')} />
				<EmptyState
					icon="bag-outline"
					title={t('basket.emptyTitle')}
					body={t('basket.emptyBody')}
					action={{ label: t('basket.startShopping'), onPress: () => router.push('/buyer/home') }}
				/>
			</Screen>
		);
	}

	return (
		<View style={styles.flex}>
			<Screen>
				<Header
					title={t('basket.title')}
					right={
						<Pressable accessibilityRole="button" onPress={clear} style={styles.clear}>
							<Ionicons name="trash-outline" size={16} color={colors.status.problem.fg} />
							<AppText variant="small" weight="semibold" color={colors.status.problem.fg}>
								{t('basket.clear')}
							</AppText>
						</Pressable>
					}
				/>
				<Pressable
					accessibilityRole="button"
					onPress={() => router.push({ pathname: '/browse/shop/[id]', params: { id: shop.id } })}
					style={styles.shop}>
					<Avatar name={name(shop)} size={36} color={colors.deep.soft} />
					<AppText weight="bold" color={colors.ink.strong} style={styles.flex} numberOfLines={1}>
						{t('basket.fromShop', { shop: name(shop) })}
					</AppText>
				</Pressable>

				<View style={[styles.list]}>
					{lines.map((l, i) => (
						<View key={l.productId}>
							{i > 0 ? <Divider /> : null}
							<View style={styles.line}>
								{l.thumbUrl ? (
									<Image source={{ uri: l.thumbUrl }} style={styles.thumb} contentFit="cover" />
								) : (
									<View style={[styles.thumb, styles.noThumb]}>
										<Ionicons name="cube-outline" size={22} color={colors.ink.muted} />
									</View>
								)}
								<View style={styles.flex}>
									<AppText weight="semibold" color={colors.ink.strong} numberOfLines={2}>
										{name(l)}
									</AppText>
									<AppText variant="small" color={colors.ink.muted}>
										{[l.unitLabel, formatPKR(l.pricePaisa)].filter(Boolean).join(' · ')}
									</AppText>
									<View style={styles.lineBottom}>
										<AppText weight="bold" color={colors.ink.strong} style={styles.flex}>
											{formatPKR(l.pricePaisa * l.quantity)}
										</AppText>
										<View style={styles.stepper}>
											<Stepper
												value={l.quantity}
												onChange={(q) => setQuantity({ ...l, shop }, q)}
											/>
										</View>
									</View>
								</View>
							</View>
						</View>
					))}
				</View>

				<Card>
					<MoneyRow
						label={`${t('basket.subtotal')} (${t('basket.items', { count })})`}
						paisa={subtotalPaisa}
						strong
					/>
					<View style={styles.note}>
						<Ionicons name="information-circle-outline" size={16} color={colors.ink.muted} />
						<AppText variant="small" color={colors.ink.muted} style={styles.flex}>
							{t('basket.priceNote')}
						</AppText>
					</View>
				</Card>
			</Screen>
			<ActionBar>
				<View style={styles.flex}>
					<AppText variant="small" color={colors.ink.muted}>
						{t('basket.items', { count })}
					</AppText>
					<AppText variant="heading" color={colors.ink.strong}>
						{formatPKR(subtotalPaisa)}
					</AppText>
				</View>
				<View style={styles.cta}>
					<Button
						testID="go-checkout"
						icon="arrow-forward"
						title={t('basket.checkout')}
						onPress={() => router.push('/checkout')}
					/>
				</View>
			</ActionBar>
		</View>
	);
}

const styles = StyleSheet.create({
	/** The checkout button gets more room than the total so its label stays on one line. */
	cta: { flex: 1.6 },
	flex: { flex: 1 },
	clear: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		minHeight: 48,
		paddingHorizontal: space[2],
	},
	shop: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48 },
	list: {
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
		paddingHorizontal: space[4],
		overflow: 'hidden',
	},
	line: { flexDirection: 'row', gap: space[3], paddingVertical: space[4] },
	lineBottom: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[2] },
	thumb: { width: 64, height: 64, borderRadius: radius.lg },
	noThumb: { backgroundColor: colors.surface.tint, alignItems: 'center', justifyContent: 'center' },
	stepper: { width: 132 },
	note: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
});
