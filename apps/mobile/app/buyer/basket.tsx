/** Buyer → Basket: items from one shop, quantities, display subtotal, go to checkout. */
import { formatPKR } from '@qareebgo/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { EmptyState, MoneyRow, useLocalName } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Card, Header, Screen, Stepper } from '@/components/ui';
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
				<ModeBadge mode="buyer" />
				<Header title={t('basket.title')} />
				<EmptyState
					icon="basket-outline"
					title={t('basket.emptyTitle')}
					body={t('basket.emptyBody')}
					action={{ label: t('basket.startShopping'), onPress: () => router.push('/buyer/home') }}
				/>
			</Screen>
		);
	}

	return (
		<Screen>
			<ModeBadge mode="buyer" />
			<Header title={t('basket.title')} subtitle={t('basket.fromShop', { shop: name(shop) })} />
			{lines.map((l) => (
				<Card key={l.productId} style={styles.line}>
					{l.thumbUrl ? (
						<Image source={{ uri: l.thumbUrl }} style={styles.thumb} contentFit="cover" />
					) : (
						<View style={[styles.thumb, styles.noThumb]} />
					)}
					<View style={styles.flex}>
						<AppText weight="semibold" numberOfLines={2}>
							{name(l)}
						</AppText>
						<AppText variant="small" color={colors.ink.muted}>
							{[l.unitLabel, formatPKR(l.pricePaisa)].filter(Boolean).join(' · ')}
						</AppText>
						<AppText weight="bold" color={colors.brand[700]}>
							{formatPKR(l.pricePaisa * l.quantity)}
						</AppText>
					</View>
					<Stepper value={l.quantity} onChange={(q) => setQuantity({ ...l, shop }, q)} />
				</Card>
			))}
			<Card>
				<MoneyRow
					label={`${t('basket.subtotal')} (${t('basket.items', { count })})`}
					paisa={subtotalPaisa}
					strong
				/>
				<AppText variant="small" color={colors.ink.muted}>
					{t('basket.priceNote')}
				</AppText>
			</Card>
			<Button
				testID="go-checkout"
				icon="arrow-forward-circle"
				title={t('basket.checkout')}
				onPress={() => router.push('/checkout')}
			/>
			<Button kind="danger" icon="trash" title={t('basket.clear')} onPress={clear} />
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	line: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	thumb: { width: 56, height: 56, borderRadius: radius.md },
	noThumb: { backgroundColor: colors.surface.tint },
});
