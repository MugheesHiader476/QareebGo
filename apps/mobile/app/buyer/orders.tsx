/** Buyer → Orders: newest first, live status, tap to track. */
import { formatPKR } from '@qareebgo/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState, StatusPill, formatWhen } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS } from '@/realtime';
import { colors, radius, space } from '@/theme';

export default function OrdersScreen() {
	const { t, lang } = useLang();
	const list = useInfiniteQuery({
		queryKey: ORDER_KEYS.buyerList,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.orders.list(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<Screen>
			<ModeBadge mode="buyer" />
			<Header title={t('orders.title')} />
			{list.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<EmptyState
					icon="receipt-outline"
					title={t('orders.emptyTitle')}
					body={t('orders.emptyBody')}
					action={{ label: t('basket.startShopping'), onPress: () => router.push('/buyer/home') }}
				/>
			) : null}
			{items.map((o) => (
				<Pressable
					key={o.id}
					accessibilityRole="button"
					onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}
					style={styles.row}>
					<View style={styles.flex}>
						<AppText weight="semibold">{o.shopName}</AppText>
						<AppText variant="small" color={colors.ink.muted}>
							{`${o.orderNo} · ${formatWhen(o.placedAt, lang)} · ${t('orders.items', { count: o.itemsCount })}`}
						</AppText>
						<StatusPill status={o.status} />
					</View>
					<AppText weight="bold">{formatPKR(o.totalPaisa)}</AppText>
				</Pressable>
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

const styles = StyleSheet.create({
	flex: { flex: 1, gap: space[1] },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
});
