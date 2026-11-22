/**
 * Marketplace building blocks shared by buyer and shop screens: status pill, shop row,
 * product card wired to the basket, order timeline, money rows, the "new basket?" sheet.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import {
	formatPKR,
	type OrderStatus,
	type ProductCard as ProductCardData,
	type ShopCard,
} from '@qareebgo/shared';
import { router } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { formatDistance } from '@/buyer/point';
import { useLang } from '@/i18n';
import { useBasket, useBasketQuantity } from '@/state/basket';
import { colors, radius, shadow, space, touch } from '@/theme';
import { AppText, BottomSheet, Button, Card, ProductCard } from './ui';

type Tone = keyof typeof colors.status;

export const STATUS_TONE: Record<OrderStatus, Tone> = {
	PLACED: 'pending',
	CONFIRMED: 'progress',
	READY_FOR_PICKUP: 'progress',
	OUT_FOR_DELIVERY: 'progress',
	DELIVERED: 'done',
	COMPLETED: 'done',
	RETURNED: 'problem',
	DELIVERY_FAILED: 'problem',
	DISPUTED: 'problem',
	REJECTED: 'problem',
	CANCELLED: 'problem',
};

/** Status in words + colour (never colour alone). */
export function StatusPill({ status }: { status: OrderStatus }) {
	const { t } = useLang();
	const tone = colors.status[STATUS_TONE[status]];
	return (
		<View style={[styles.pill, { backgroundColor: tone.bg }]}>
			<AppText variant="small" weight="semibold" color={tone.fg}>
				{t(`status.${status}`)}
			</AppText>
		</View>
	);
}

/** Name in the reader's language when the shop/product gave an Urdu name. */
export function useLocalName() {
	const { lang } = useLang();
	return (x: { name: string; nameUr?: string | null }) =>
		lang === 'ur' && x.nameUr ? x.nameUr : x.name;
}

export function ShopRow({ shop }: { shop: ShopCard }) {
	const { t } = useLang();
	const name = useLocalName();
	return (
		<Pressable
			accessibilityRole="button"
			onPress={() => router.push({ pathname: '/browse/shop/[id]', params: { id: shop.id } })}
			style={({ pressed }) => [styles.shopRow, shadow.card, pressed && { opacity: 0.88 }]}>
			<View style={styles.shopIcon}>
				<Ionicons name="storefront" size={26} color={colors.brand[600]} />
			</View>
			<View style={styles.flex}>
				<AppText weight="semibold" numberOfLines={1}>
					{name(shop)}
				</AppText>
				<AppText variant="small" color={colors.ink.muted} numberOfLines={1}>
					{[
						t('browse.away', { distance: formatDistance(shop.distanceM) }),
						shop.todaysHours === 'closed'
							? t('browse.closedToday')
							: shop.todaysHours
								? t('browse.hoursToday', { hours: shop.todaysHours })
								: null,
					]
						.filter(Boolean)
						.join(' · ')}
				</AppText>
				{shop.minOrderPaisa > 0 ? (
					<AppText variant="small" color={colors.ink.muted}>
						{t('browse.minOrder', { amount: formatPKR(shop.minOrderPaisa) })}
					</AppText>
				) : null}
			</View>
			<OpenBadge open={shop.isOpenNow} />
		</Pressable>
	);
}

export function OpenBadge({ open }: { open: boolean }) {
	const { t } = useLang();
	const tone = open ? colors.status.done : colors.status.problem;
	return (
		<View style={[styles.pill, { backgroundColor: tone.bg }]}>
			<AppText variant="small" weight="semibold" color={tone.fg}>
				{open ? t('browse.openNow') : t('browse.closedNow')}
			</AppText>
		</View>
	);
}

/** A product card whose stepper writes to the basket. */
export function BuyProductCard({ product, wide }: { product: ProductCardData; wide?: boolean }) {
	const { t } = useLang();
	const name = useLocalName();
	const quantity = useBasketQuantity(product.id);
	const setQuantity = useBasket((s) => s.setQuantity);
	return (
		<Pressable
			accessibilityRole="button"
			style={wide ? styles.flex : styles.gridItem}
			onPress={() => router.push({ pathname: '/browse/product/[id]', params: { id: product.id } })}>
			<ProductCard
				name={name(product)}
				unit={product.unitLabel ?? ''}
				pricePaisa={product.pricePaisa}
				compareAtPaisa={product.compareAtPaisa}
				shopName={name(product.shop)}
				{...(product.thumbUrl ? { imageUri: product.thumbUrl } : {})}
				quantity={product.inStock ? quantity : 0}
				addLabel={product.inStock ? t('browse.add') : t('browse.outOfStock')}
				onChangeQuantity={(next) => {
					if (!product.inStock) return;
					setQuantity(
						{
							productId: product.id,
							name: product.name,
							nameUr: product.nameUr,
							unitLabel: product.unitLabel,
							pricePaisa: product.pricePaisa,
							thumbUrl: product.thumbUrl,
							shop: { id: product.shop.id, name: product.shop.name, nameUr: product.shop.nameUr },
						},
						next,
					);
				}}
			/>
		</Pressable>
	);
}

/** Asks "start a new basket?" when the buyer adds an item from a second shop. Mount once. */
export function ShopSwitchSheet() {
	const { t } = useLang();
	const name = useLocalName();
	const pending = useBasket((s) => s.pending);
	const shop = useBasket((s) => s.shop);
	const resolve = useBasket((s) => s.resolvePending);
	return (
		<BottomSheet
			visible={pending !== null}
			onClose={() => resolve(false)}
			title={t('basket.changeShopTitle')}>
			<AppText color={colors.ink.muted}>
				{t('basket.changeShopBody', { shop: shop ? name(shop) : '' })}
			</AppText>
			<Button icon="refresh" title={t('basket.changeShopYes')} onPress={() => resolve(true)} />
			<Button kind="secondary" title={t('basket.keep')} onPress={() => resolve(false)} />
		</BottomSheet>
	);
}

export function MoneyRow({
	label,
	paisa,
	strong,
}: {
	label: string;
	paisa: number;
	strong?: boolean;
}) {
	return (
		<View style={styles.moneyRow}>
			<AppText
				style={styles.flex}
				weight={strong ? 'bold' : 'regular'}
				color={strong ? colors.ink.strong : colors.ink.muted}>
				{label}
			</AppText>
			<AppText weight={strong ? 'bold' : 'semibold'} color={colors.ink.strong}>
				{formatPKR(paisa)}
			</AppText>
		</View>
	);
}

const pkTime = (iso: string, lang: string) =>
	new Intl.DateTimeFormat(lang === 'ur' ? 'ur-PK' : 'en-PK', {
		timeZone: 'Asia/Karachi',
		hour: 'numeric',
		minute: '2-digit',
		day: 'numeric',
		month: 'short',
		numberingSystem: 'latn',
	}).format(new Date(iso));

export function formatWhen(iso: string, lang: string) {
	try {
		return pkTime(iso, lang);
	} catch {
		return new Date(iso).toLocaleString();
	}
}

/** Order steps, newest last. */
export function Timeline({
	events,
}: {
	events: { toStatus: OrderStatus; actorType: string; at: string }[];
}) {
	const { t, lang } = useLang();
	return (
		<View style={styles.timeline}>
			{events.map((e, i) => (
				<View key={`${e.at}-${i}`} style={styles.step}>
					<View
						style={[styles.dot, { backgroundColor: colors.status[STATUS_TONE[e.toStatus]].fg }]}
					/>
					<View style={styles.flex}>
						<AppText weight="semibold">{t(`status.${e.toStatus}`)}</AppText>
						<AppText variant="small" color={colors.ink.muted}>
							{`${formatWhen(e.at, lang)} · ${t(`orders.by.${e.actorType}`, { defaultValue: e.actorType })}`}
						</AppText>
					</View>
				</View>
			))}
		</View>
	);
}

/** Opens the phone dialer (the call itself stays outside the app). */
export function CallButton({ phone, label }: { phone: string; label: string }) {
	return (
		<Button
			kind="secondary"
			icon="call"
			title={label}
			onPress={() => void Linking.openURL(`tel:${phone}`)}
		/>
	);
}

export function EmptyState({
	icon,
	title,
	body,
	action,
}: {
	icon: keyof typeof Ionicons.glyphMap;
	title: string;
	body?: string;
	action?: { label: string; onPress: () => void };
}) {
	return (
		<Card style={styles.empty}>
			<View style={styles.emptyIcon}>
				<Ionicons name={icon} size={36} color={colors.brand[600]} />
			</View>
			<AppText variant="heading" center>
				{title}
			</AppText>
			{body ? (
				<AppText center color={colors.ink.muted}>
					{body}
				</AppText>
			) : null}
			{action ? <Button title={action.label} onPress={action.onPress} /> : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gridItem: { width: '48%' },
	pill: {
		alignSelf: 'flex-start',
		paddingHorizontal: space[3],
		paddingVertical: space[1],
		borderRadius: radius.full,
	},
	shopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		padding: space[3],
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
	shopIcon: {
		width: 52,
		height: 52,
		borderRadius: 14,
		backgroundColor: colors.surface.tint,
		alignItems: 'center',
		justifyContent: 'center',
	},
	moneyRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 },
	timeline: { gap: space[3] },
	step: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
	dot: { width: 12, height: 12, borderRadius: 6, marginTop: 6 },
	empty: {
		alignItems: 'center',
		paddingVertical: space[8],
		paddingHorizontal: space[5],
		gap: space[3],
	},
	emptyIcon: {
		width: 76,
		height: 76,
		borderRadius: 38,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.brand[50],
		marginBottom: space[1],
	},
});
