/** Paged product grid with sort chips — used by category, shop and search screens. */
import { PRODUCT_SORTS } from '@qareebgo/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { BuyProductCard } from '@/components/market';
import { AppText, Button, Chip, Notice } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, space } from '@/theme';

type Sort = (typeof PRODUCT_SORTS)[number];

export function ProductList({
	addressId,
	lat,
	lng,
	categoryId,
	shopId,
	q,
}: {
	/** Cache key part — the saved address, never the raw location (D-063). */
	addressId: string;
	lat: number;
	lng: number;
	categoryId?: string;
	shopId?: string;
	q?: string;
}) {
	const { t } = useLang();
	const [sort, setSort] = useState<Sort>(q ? 'relevance' : 'nearest');
	const list = useInfiniteQuery({
		queryKey: ['browse', 'products', { addressId, categoryId, shopId, q, sort }],
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.browse.products({
				lat,
				lng,
				sort,
				limit: 20,
				...(categoryId ? { categoryId } : {}),
				...(shopId ? { shopId } : {}),
				...(q ? { q } : {}),
				...(pageParam ? { cursor: pageParam } : {}),
			}),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const items = list.data?.pages.flatMap((p) => p.items) ?? [];
	const sorts = PRODUCT_SORTS.filter((s) => s !== 'relevance' || q);

	return (
		<View style={styles.wrap}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.chips}>
				{sorts.map((s) => (
					<Chip
						key={s}
						label={t(`browse.sort.${s}`)}
						selected={sort === s}
						onPress={() => setSort(s)}
					/>
				))}
			</ScrollView>
			{list.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<AppText center color={colors.ink.muted}>
					{t('browse.noResults')}
				</AppText>
			) : null}
			<View style={styles.grid}>
				{items.map((p) => (
					<BuyProductCard key={p.id} product={p} />
				))}
			</View>
			{list.hasNextPage ? (
				<Button
					kind="secondary"
					title={t('browse.loadMore')}
					loading={list.isFetchingNextPage}
					onPress={() => void list.fetchNextPage()}
				/>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space[3] },
	chips: { gap: space[2], paddingVertical: space[1] },
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
});
