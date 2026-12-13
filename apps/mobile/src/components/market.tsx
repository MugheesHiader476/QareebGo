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
import { Linking, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { formatDistance } from '@/buyer/point';
import { useLang } from '@/i18n';
import { useBasket, useBasketQuantity } from '@/state/basket';
import { ORDER_STAGES, STAGE_OF } from '@/state/order-stage';
import { colors, radius, space } from '@/theme';
import { AppText, Avatar, BottomSheet, Button, ProductCard } from './ui';
import { cardPhoto, useDataSaver } from '@/state/data-saver';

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
			<View style={[styles.pillDot, { backgroundColor: tone.fg }]} />
			<AppText variant="small" weight="semibold" color={tone.fg}>
				{t(`status.${status}`)}
			</AppText>
		</View>
	);
}

const STAGES = ORDER_STAGES;

/** Five-step tracker (placed → packing → packed → on the way → delivered); hidden for ended orders. */
export function OrderProgress({ status }: { status: OrderStatus }) {
	const { t } = useLang();
	const { width, fontScale } = useWindowDimensions();
	const compact = width < 360 || fontScale > 1.3;
	const at = STAGE_OF[status];
	if (at === undefined) return null;
	return (
		<View
			style={styles.progress}
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel={t('orders.stageOf', {
				step: at + 1,
				total: STAGES.length,
				stage: t(`orders.stage.${STAGES[at]}`),
			})}>
			<View style={styles.bars}>
				{STAGES.map((s, i) => (
					<View key={s} style={[styles.bar, i <= at && styles.barOn]} />
				))}
			</View>
			{compact ? (
				// Narrow phone or big text: one readable line instead of five squeezed labels.
				<AppText variant="small" weight="semibold" color={colors.ink.strong}>
					{t('orders.stageOf', {
						step: at + 1,
						total: STAGES.length,
						stage: t(`orders.stage.${STAGES[at]}`),
					})}
				</AppText>
			) : (
				<View style={styles.stageRow}>
					{STAGES.map((s, i) => (
						<AppText
							key={s}
							variant="small"
							weight={i === at ? 'bold' : 'regular'}
							color={i === at ? colors.ink.strong : colors.ink.muted}
							style={styles.stage}
							numberOfLines={2}>
							{t(`orders.stage.${s}`)}
						</AppText>
					))}
				</View>
			)}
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
			style={({ pressed }) => [
				styles.shopRow,
				pressed && { backgroundColor: colors.surface.tint },
			]}>
			<Avatar name={name(shop)} size={48} color={colors.deep.soft} />
			<View style={styles.flex}>
				<AppText weight="semibold" color={colors.ink.strong} numberOfLines={2}>
					{name(shop)}
				</AppText>
				{shop.ratingCount > 0 ? (
					<View style={styles.rating}>
						<Ionicons name="star" size={13} color="#c98a0b" />
						<AppText variant="small" weight="semibold" color={colors.ink.strong}>
							{`${shop.ratingAvg.toFixed(1)} (${shop.ratingCount})`}
						</AppText>
					</View>
				) : null}
				<AppText variant="small" color={colors.ink.muted} numberOfLines={2}>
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
			<View style={[styles.pillDot, { backgroundColor: tone.fg }]} />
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
	const photo = cardPhoto(
		product,
		useDataSaver((s) => s.on),
	);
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
				shopName={
					product.shop.ratingCount > 0
						? `${name(product.shop)} ★ ${product.shop.ratingAvg.toFixed(1)}`
						: name(product.shop)
				}
				{...(photo ? { imageUri: photo } : {})}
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

/** A calendar date (YYYY-MM-DD, e.g. a holiday day) as "Fri 20 Mar". */
export function formatDay(isoDate: string, lang: string) {
	try {
		return new Intl.DateTimeFormat(lang === 'ur' ? 'ur-PK' : 'en-PK', {
			timeZone: 'UTC',
			weekday: 'short',
			day: 'numeric',
			month: 'short',
			numberingSystem: 'latn',
		}).format(new Date(`${isoDate}T00:00:00Z`));
	} catch {
		return isoDate;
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
					<View style={styles.rail}>
						<View
							style={[
								styles.dot,
								{ backgroundColor: colors.status[STATUS_TONE[e.toStatus]].fg },
								i === events.length - 1 && styles.dotLast,
							]}
						/>
						{i < events.length - 1 ? <View style={styles.railLine} /> : null}
					</View>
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
		<View style={styles.empty}>
			<View style={styles.emptyIcon}>
				<Ionicons name={icon} size={28} color={colors.brand[700]} />
			</View>
			<AppText variant="heading" color={colors.ink.strong} center>
				{title}
			</AppText>
			{body ? (
				<AppText center color={colors.ink.muted}>
					{body}
				</AppText>
			) : null}
			{action ? (
				<View style={styles.emptyAction}>
					<Button title={action.label} onPress={action.onPress} />
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gridItem: { width: '48%' },
	pill: {
		alignSelf: 'flex-start',
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 10,
		paddingVertical: 3,
		borderRadius: radius.full,
	},
	pillDot: { width: 6, height: 6, borderRadius: 3 },
	shopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: 76,
		padding: space[3],
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
	rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
	progress: { gap: space[2] },
	bars: { flexDirection: 'row', gap: 4 },
	bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surface.lineStrong },
	barOn: { backgroundColor: colors.brand[600] },
	stageRow: { flexDirection: 'row', gap: 4 },
	stage: { flex: 1 },
	moneyRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 },
	timeline: { gap: 0 },
	step: { flexDirection: 'row', gap: space[3], alignItems: 'stretch', minHeight: 52 },
	rail: { width: 16, alignItems: 'center' },
	railLine: { flex: 1, width: 2, backgroundColor: colors.surface.lineStrong, marginVertical: 2 },
	dot: { width: 10, height: 10, borderRadius: 5, marginTop: 7 },
	dotLast: {
		width: 14,
		height: 14,
		borderRadius: 7,
		marginTop: 5,
		borderWidth: 3,
		borderColor: colors.surface.DEFAULT,
	},
	empty: {
		alignItems: 'center',
		paddingVertical: space[8],
		paddingHorizontal: space[4],
		gap: space[2],
	},
	emptyIcon: {
		width: 56,
		height: 56,
		borderRadius: 28,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
		marginBottom: space[2],
	},
	emptyAction: { alignSelf: 'stretch', marginTop: space[3] },
});
