/**
 * Shop → Orders (docs/plan/10 §3.3): New / Packing / Packed / On the way / Done. New orders ring
 * (overlay) and show a countdown; a banner warns when the shop is paused or outside its hours.
 */
import { formatPKR, SHOP_ORDER_TABS, type ShopOrderView } from '@qareebgo/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState, StatusPill, formatWhen } from '@/components/market';
import {
	AppText,
	Button,
	Card,
	Chip,
	ChipRow,
	HeaderBand,
	Notice,
	Screen,
	Skeleton,
} from '@/components/ui';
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
		<Screen
			header={
				<HeaderBand testID="shop-orders-band">
					<View style={styles.row}>
						<View style={styles.flex}>
							<AppText variant="title" color={colors.ink.inverse}>
								{t('shopOrders.title')}
							</AppText>
							{s ? (
								<AppText color={colors.deep.muted} numberOfLines={1}>
									{s.name}
								</AppText>
							) : null}
						</View>
						{s ? (
							<View style={[styles.state, { backgroundColor: openTone(s).bg }]}>
								<View style={[styles.stateDot, { backgroundColor: openTone(s).fg }]} />
								<AppText variant="small" weight="bold" color={openTone(s).fg}>
									{!s.isOpen
										? t('shopOrders.paused')
										: s.isOpenNow
											? t('browse.openNow')
											: t('browse.closedNow')}
								</AppText>
							</View>
						) : null}
					</View>
				</HeaderBand>
			}>
			{s && !s.isOpen ? (
				<Card style={styles.paused}>
					<View style={styles.row}>
						<Ionicons name="pause-circle" size={28} color={colors.status.problem.fg} />
						<View style={styles.flex}>
							<AppText weight="bold" color={colors.ink.strong}>
								{t('shopOrders.pausedTitle')}
							</AppText>
							<AppText variant="small" color={colors.ink.muted}>
								{t('shopOrders.pausedBody')}
							</AppText>
						</View>
					</View>
					<Button
						icon="play-circle"
						title={t('shopOrders.resume')}
						loading={resume.isPending}
						onPress={() => resume.mutate()}
					/>
				</Card>
			) : null}
			{s && s.isOpen && !s.isOpenNow ? (
				<Notice tone="info">{`${t('shopOrders.closedTitle')} — ${t('shopOrders.closedBody')}`}</Notice>
			) : null}
			{s?.status === 'SUSPENDED' ? (
				<Notice tone="problem">{t('shopOrders.staffPaused')}</Notice>
			) : null}
			{!pushSupported() ? <Notice tone="info">{t('shopOrders.pushOff')}</Notice> : null}

			<ChipRow wrap>
				{SHOP_ORDER_TABS.map((k) => (
					<Chip
						key={k}
						label={t(`shopOrders.tabs.${k}`)}
						selected={tab === k}
						onPress={() => setTab(k)}
					/>
				))}
			</ChipRow>

			{list.isPending ? <Skeleton rows={3} height={112} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<EmptyState
					icon={tab === 'new' ? 'notifications-outline' : 'file-tray-outline'}
					title={t(`shopOrders.emptyTabs.${tab}`)}
					{...(tab === 'new' ? { body: t('shopOrders.emptyNewBody') } : {})}
				/>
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

const openTone = (s: { isOpen: boolean; isOpenNow: boolean }) =>
	s.isOpen && s.isOpenNow ? colors.status.done : colors.status.problem;

function OrderRow({ order: o, since }: { order: ShopOrderView; since: number }) {
	const { t, lang } = useLang();
	const left = useCountdown(o.respondWithinSec, since);
	const count = o.items.reduce((n, i) => n + i.quantity, 0);
	const preview = o.items
		.slice(0, 2)
		.map((i) => `${i.quantity}× ${i.name}`)
		.join(', ');
	const isNew = o.status === 'PLACED';
	return (
		<Pressable
			accessibilityRole="button"
			onPress={() => router.push({ pathname: '/shop-order/[id]', params: { id: o.id } })}
			style={({ pressed }) => [
				styles.card,
				isNew && styles.cardNew,
				pressed && { backgroundColor: colors.surface.tint },
			]}>
			<View style={styles.row}>
				<AppText weight="bold" color={colors.ink.strong} style={styles.flex}>
					{`#${o.orderNo} · ${o.buyer.firstName}`}
				</AppText>
				{left !== null ? (
					<View style={styles.timer}>
						<Ionicons name="timer-outline" size={14} color={colors.saffron.on} />
						<AppText variant="small" weight="bold" color={colors.saffron.on}>
							{mmss(left)}
						</AppText>
					</View>
				) : (
					<StatusPill status={o.status} />
				)}
			</View>
			<AppText color={colors.ink.DEFAULT} numberOfLines={2}>
				{preview}
				{o.items.length > 2 ? ` +${o.items.length - 2}` : ''}
			</AppText>
			<View style={styles.row}>
				<AppText variant="small" color={colors.ink.muted} style={styles.flex}>
					{`${formatWhen(o.placedAt, lang)} · ${t('orders.items', { count })}`}
				</AppText>
				<AppText weight="bold" color={colors.ink.strong}>
					{formatPKR(o.totalPaisa)}
				</AppText>
			</View>
			{left !== null ? (
				<AppText variant="small" weight="semibold" color={colors.status.pending.fg}>
					{t('shopOrders.respondIn', { time: mmss(left) })}
				</AppText>
			) : null}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	state: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: space[3],
		paddingVertical: 6,
		borderRadius: 99,
	},
	stateDot: { width: 8, height: 8, borderRadius: 4 },
	paused: { gap: space[3], borderColor: colors.status.problem.fg },
	card: {
		gap: space[2],
		padding: space[4],
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	/** A waiting order: saffron edge on the reading side + the countdown chip (never colour alone). */
	cardNew: { borderColor: colors.saffron.DEFAULT, borderStartWidth: 4 },
	timer: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: space[2],
		paddingVertical: 3,
		borderRadius: 99,
		backgroundColor: colors.saffron.DEFAULT,
	},
});
