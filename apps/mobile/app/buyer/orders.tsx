/**
 * Buyer → Orders: what is on its way right now (with live progress) on top, past orders below
 * to check or order again.
 */
import { formatPKR, type OrderStatus } from '@qareebgo/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState, OrderProgress, StatusPill, formatWhen } from '@/components/market';
import {
	AppText,
	Avatar,
	Button,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS } from '@/realtime';
import { colors, radius, space } from '@/theme';

const ACTIVE = new Set<OrderStatus>([
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
]);

export default function OrdersScreen() {
	const { t, lang } = useLang();
	const list = useInfiniteQuery({
		queryKey: ORDER_KEYS.buyerList,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.orders.list(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];
	const active = items.filter((o) => ACTIVE.has(o.status));
	const past = items.filter((o) => !ACTIVE.has(o.status));

	const card = (o: (typeof items)[number], live: boolean) => (
		<Pressable
			key={o.id}
			accessibilityRole="button"
			onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}
			style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surface.tint }]}>
			{live ? (
				<View style={styles.headline}>
					<AppText variant="section" color={colors.brand[700]}>
						{t(`orders.headline.${o.status}`)}
					</AppText>
					<AppText color={colors.ink.muted}>{t(`orders.next.${o.status}`)}</AppText>
				</View>
			) : null}
			{live ? <OrderProgress status={o.status} /> : null}
			<View style={styles.row}>
				<Avatar name={o.shopName} size={44} color={colors.deep.soft} />
				<View style={styles.flex}>
					<AppText weight="semibold" color={colors.ink.strong} numberOfLines={2}>
						{o.shopName}
					</AppText>
					<AppText variant="small" color={colors.ink.muted}>
						{`${formatWhen(o.placedAt, lang)} · ${t('orders.items', { count: o.itemsCount })}`}
					</AppText>
				</View>
				<AppText weight="semibold" color={colors.ink.strong}>
					{formatPKR(o.totalPaisa)}
				</AppText>
			</View>
			<View style={styles.row}>
				{live ? <View style={styles.flex} /> : <StatusPill status={o.status} />}
				<AppText variant="small" color={colors.ink.muted} style={styles.orderNo}>
					{`#${o.orderNo}`}
				</AppText>
			</View>
		</Pressable>
	);

	return (
		<Screen>
			<Header title={t('orders.title')} />
			{list.isPending ? <Skeleton rows={3} height={104} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<EmptyState
					icon="receipt-outline"
					title={t('orders.emptyTitle')}
					body={t('orders.emptyBody')}
					action={{ label: t('basket.startShopping'), onPress: () => router.push('/buyer/home') }}
				/>
			) : null}
			{active.length > 0 ? (
				<>
					<SectionHeader title={t('orders.active')} />
					{active.map((o) => card(o, true))}
				</>
			) : null}
			{past.length > 0 ? (
				<>
					<SectionHeader title={t('orders.past')} />
					{past.map((o) => card(o, false))}
				</>
			) : null}
			{list.hasNextPage ? (
				<Button
					kind="secondary"
					title={t('browse.loadMore')}
					loading={list.isFetchingNextPage}
					onPress={() => void list.fetchNextPage()}
				/>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	card: {
		gap: space[3],
		padding: space[4],
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	orderNo: { marginStart: 'auto' },
	headline: { gap: 2 },
});
