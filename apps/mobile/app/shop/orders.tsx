/**
 * Shop → Orders (docs/plan/10 §3.3): New / Packing / Packed / On the way / Done. New orders ring
 * (overlay) and show a countdown; a banner warns when the shop is paused or outside its hours.
 */
import { formatPKR, SHOP_ORDER_TABS, type ShopOrderView } from '@qareebgo/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { StatusPill, formatWhen } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Chip, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { pushSupported } from '@/push';
import { ORDER_KEYS } from '@/realtime';
import { mmss, useCountdown } from '@/shop/countdown';
import { SHOP_QUERY } from '@/shop/queries';
import { colors, radius, space } from '@/theme';

type Tab = (typeof SHOP_ORDER_TABS)[number];

export default function ShopOrdersScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const [tab, setTab] = useState<Tab>('new');
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	const list = useInfiniteQuery({
		queryKey: [...ORDER_KEYS.shopList, tab],
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.shopOrders.list(tab, pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
		// Fallback when the live connection drops: check new orders every 20 s.
		refetchInterval: tab === 'new' ? 20_000 : false,
	});
	const resume = useMutation({
		mutationFn: () => api.shopOrders.settings({ isOpen: true }),
		onSuccess: (data) => queryClient.setQueryData(SHOP_QUERY, data),
	});
	const s = shop.data?.shop;
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<Screen>
			<ModeBadge mode="shop" />
			<Header title={t('shopOrders.title')} />
			{s && !s.isOpen ? (
				<Notice tone="problem">{`${t('shopOrders.pausedTitle')} — ${t('shopOrders.pausedBody')}`}</Notice>
			) : null}
			{s && !s.isOpen ? (
				<Button
					icon="play-circle"
					title={t('shopOrders.resume')}
					loading={resume.isPending}
					onPress={() => resume.mutate()}
				/>
			) : null}
			{s && s.isOpen && !s.isOpenNow ? (
				<Notice tone="info">{`${t('shopOrders.closedTitle')} — ${t('shopOrders.closedBody')}`}</Notice>
			) : null}
			{!pushSupported() ? <Notice tone="info">{t('shopOrders.pushOff')}</Notice> : null}

			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.tabs}>
				{SHOP_ORDER_TABS.map((k) => (
					<Chip
						key={k}
						label={t(`shopOrders.tabs.${k}`)}
						selected={tab === k}
						onPress={() => setTab(k)}
					/>
				))}
			</ScrollView>

			{list.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<AppText center color={colors.ink.muted}>
					{t('shopOrders.empty')}
				</AppText>
			) : null}
			{items.map((o) => (
				<OrderRow key={o.id} order={o} since={list.dataUpdatedAt} />
			))}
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

function OrderRow({ order: o, since }: { order: ShopOrderView; since: number }) {
	const { t, lang } = useLang();
	const left = useCountdown(o.respondWithinSec, since);
	return (
		<Pressable
			accessibilityRole="button"
			onPress={() => router.push({ pathname: '/shop-order/[id]', params: { id: o.id } })}
			style={[styles.row, o.status === 'PLACED' && styles.rowNew]}>
			<View style={styles.flex}>
				<AppText weight="bold">{`${o.orderNo} · ${o.buyer.firstName}`}</AppText>
				<AppText variant="small" color={colors.ink.muted}>
					{`${formatWhen(o.placedAt, lang)} · ${t('orders.items', { count: o.items.reduce((n, i) => n + i.quantity, 0) })}`}
				</AppText>
				<StatusPill status={o.status} />
				{left !== null ? (
					<AppText weight="bold" color={colors.status.problem.fg}>
						{t('shopOrders.respondIn', { time: mmss(left) })}
					</AppText>
				) : null}
			</View>
			<AppText weight="bold">{formatPKR(o.totalPaisa)}</AppText>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1, gap: space[1] },
	tabs: { gap: space[2], paddingVertical: space[1] },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	rowNew: {
		borderColor: colors.status.pending.fg,
		borderWidth: 2,
		backgroundColor: colors.status.pending.bg,
	},
});
