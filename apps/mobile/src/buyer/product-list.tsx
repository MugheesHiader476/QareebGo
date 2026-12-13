/**
 * Paged product grid with sort chips and filters (in stock only — on by default — and a price band, D-104) —
 * used by category, shop and search screens.
 */
import { PRICE_BANDS, type PriceBandKey, PRODUCT_SORTS } from '@qareebgo/shared';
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
	const [inStockOnly, setInStockOnly] = useState(true);
	const [band, setBand] = useState<PriceBandKey | null>(null);
	const price = PRICE_BANDS.find((b) => b.key === band);
	const list = useInfiniteQuery({
		queryKey: ['browse', 'products', { addressId, categoryId, shopId, q, sort, inStockOnly, band }],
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
				...(inStockOnly ? { inStock: 'true' as const } : {}),
				...(price ? { minPricePaisa: price.min } : {}),
				...(price?.max ? { maxPricePaisa: price.max } : {}),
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
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.chips}>
				<Chip
					label={t('browse.filter.inStock')}
					selected={inStockOnly}
					onPress={() => setInStockOnly((v) => !v)}
				/>
				{PRICE_BANDS.map((b) => (
					<Chip
						key={b.key}
						label={t(`browse.filter.price.${b.key}`)}
						selected={band === b.key}
						onPress={() => setBand((cur) => (cur === b.key ? null : b.key))}
					/>
				))}
			</ScrollView>
			{list.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && items.length === 0 ? (
				<AppText center color={colors.ink.muted}>
					{inStockOnly || band ? t('browse.filter.noResults') : t('browse.noResults')}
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
