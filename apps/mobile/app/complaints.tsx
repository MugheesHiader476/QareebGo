/** Shop: complaints about my orders (M5). */
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import { AppText, Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

export default function ComplaintsScreen() {
	const { t, lang } = useLang();
	const list = useInfiniteQuery({
		queryKey: ['shop-tickets'],
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.afterSales.shopTickets(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<Screen>
			<Header
				title={t('money.complaints')}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/shop/earnings'))}
			/>
			{list.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && !items.length ? (
				<AppText color={colors.ink.muted}>{t('money.noComplaints')}</AppText>
			) : null}
			{items.map((tk) => (
				<Pressable
					key={tk.id}
					accessibilityRole="button"
					onPress={() =>
						router.push({ pathname: '/ticket/[id]', params: { id: tk.id, as: 'shop' } })
					}
					style={styles.row}>
					<AppText weight="semibold">{t('ticket.order', { orderNo: tk.orderNo ?? '' })}</AppText>
					<AppText color={tk.status === 'OPEN' ? colors.status.problem.fg : colors.ink.muted}>
						{`${t(`afterSales.categories.${tk.category}`)} · ${t(`ticket.statuses.${tk.status}`)} · ${formatWhen(tk.createdAt, lang)}`}
					</AppText>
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
	row: {
		gap: space[1],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
		minHeight: 56,
	},
});
