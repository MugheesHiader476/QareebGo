/**
 * "Shop again" on Buyer Home (doc 18 §2.7, D-102): the last delivered basket, one tap puts it back in the
 * basket at today's prices. Items that are gone or sold out are left out and counted. Hidden when there is
 * nothing to reorder, so a new buyer never sees an empty card.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { formatPKR, type ShopAgainView } from '@qareebgo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AppText, BottomSheet, Button, Card } from '@/components/ui';
import { useLang } from '@/i18n';
import { useBasket } from '@/state/basket';
import { colors, space } from '@/theme';

type Last = NonNullable<ShopAgainView['last']>;

export function ShopAgainCard() {
	const { t, lang } = useLang();
	const [confirming, setConfirming] = useState(false);
	const basketLines = useBasket((s) => s.lines.length);
	const refill = useBasket((s) => s.refill);
	const again = useQuery({ queryKey: ['shop-again'], queryFn: () => api.orders.shopAgain() });
	const last = again.data?.last;
	if (!last) return null;

	const shopName = lang === 'ur' && last.shop.nameUr ? last.shop.nameUr : last.shop.name;
	const count = last.items.reduce((n, i) => n + i.quantity, 0);
	const total = last.items.reduce((n, i) => n + i.pricePaisa * i.quantity, 0);
	const names = last.items
		.map((i) => (lang === 'ur' && i.nameUr ? i.nameUr : i.name))
		.slice(0, 3)
		.join('، ');

	const fill = (l: Last) => {
		refill(
			l.shop,
			l.items.map(({ productId, name, nameUr, unitLabel, pricePaisa, thumbUrl, quantity }) => ({
				productId,
				name,
				nameUr,
				unitLabel,
				pricePaisa,
				thumbUrl,
				quantity,
			})),
		);
		setConfirming(false);
		router.push('/buyer/basket');
	};

	return (
		<Card style={styles.card}>
			<View style={styles.row}>
				<Ionicons name="refresh-circle" size={28} color={colors.brand[700]} />
				<View style={styles.flex}>
					<AppText weight="semibold">{t('shopAgain.title', { shop: shopName })}</AppText>
					<AppText variant="small" color={colors.ink.muted} numberOfLines={1}>
						{names}
					</AppText>
					<AppText variant="small" color={colors.ink.muted}>
						{t('shopAgain.summary', { count, total: formatPKR(total) })}
					</AppText>
					{last.missingCount > 0 ? (
						<AppText variant="small" color={colors.ink.muted}>
							{t('shopAgain.missing', { count: last.missingCount })}
						</AppText>
					) : null}
				</View>
			</View>
			<Button
				icon="basket"
				title={t('shopAgain.add')}
				onPress={() => (basketLines > 0 ? setConfirming(true) : fill(last))}
			/>
			<BottomSheet
				visible={confirming}
				onClose={() => setConfirming(false)}
				title={t('shopAgain.replaceTitle')}>
				<AppText>{t('shopAgain.replaceBody')}</AppText>
				<Button title={t('shopAgain.replace')} onPress={() => fill(last)} />
				<Button kind="secondary" title={t('common.cancel')} onPress={() => setConfirming(false)} />
			</BottomSheet>
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space[3] },
	row: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
	flex: { flex: 1, gap: 2 },
});
