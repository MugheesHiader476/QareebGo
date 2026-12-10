/**
 * Buyer → Categories: main categories that have products in the buyer's district; tap one to see
 * its sub-categories, then the items.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CategoryView } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { api } from '@/api';
import { departmentIcon } from '@/buyer/departments';
import { useDeliveryAddress } from '@/buyer/point';
import { EmptyState } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Button,
	Header,
	ListGroup,
	ListRow,
	Notice,
	Screen,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

const GAP = space[3];

/**
 * Columns that keep labels readable: 3 on wide phones at normal text size, 2 on narrow phones
 * or bigger text, 1 at very large text (labels wrap instead of being cut).
 */
function useColumns() {
	const { width, fontScale } = useWindowDimensions();
	if (fontScale >= 1.6) return 1;
	if (width >= 400 && fontScale <= 1.1) return 3;
	return 2;
}

/** Categories — "Explore": every department as a picture tile; tap to pick an aisle. */
export default function CategoriesScreen() {
	const { t, lang } = useLang();
	const { address } = useDeliveryAddress();
	const columns = useColumns();
	const { width } = useWindowDimensions();
	const tileWidth = Math.floor((width - space[4] * 2 - GAP * (columns - 1)) / columns);
	const [openId, setOpenId] = useState<string | null>(null);
	// Home's department shortcuts open that department's aisles here.
	// `at` changes on every tap, so the same department opens again after its sheet was closed.
	const { open: openParam, at } = useLocalSearchParams<{ open?: string; at?: string }>();
	useEffect(() => {
		if (openParam) setOpenId(openParam);
	}, [openParam, at]);
	const tree = useQuery({
		queryKey: ['categories', address?.districtId ?? null],
		queryFn: () => api.catalog.categories(address?.districtId),
	});
	const items = (tree.data?.items ?? []).filter((c) => !address || c.productCount > 0);
	const roots = items.filter((c) => c.level === 1);
	const childrenOf = (id: string) => items.filter((c) => c.parentId === id);
	const name = (c: CategoryView) => (lang === 'ur' ? c.nameUr : c.nameEn);
	const open = (c: CategoryView) => {
		setOpenId(null);
		router.push({ pathname: '/browse/category/[id]', params: { id: c.id, title: name(c) } });
	};
	const current = roots.find((r) => r.id === openId);
	const kids = current ? childrenOf(current.id) : [];

	return (
		<Screen>
			<Header title={t('tabs.categories')} subtitle={t('browse.categoriesSubtitle')} />
			{tree.isPending ? <Skeleton rows={3} height={120} /> : null}
			{tree.isError ? (
				<>
					<Notice tone="problem">{errorMessage(t, tree.error)}</Notice>
					<Button
						kind="secondary"
						icon="refresh"
						title={t('common.retry')}
						onPress={() => void tree.refetch()}
					/>
				</>
			) : null}
			{tree.data && roots.length === 0 ? (
				<EmptyState
					icon="grid-outline"
					title={t('browse.noShopsTitle')}
					body={t('browse.noShopsBody')}
				/>
			) : null}
			<View style={styles.grid}>
				{roots.map((root) => (
					<Pressable
						key={root.id}
						accessibilityRole="button"
						onPress={() => (childrenOf(root.id).length ? setOpenId(root.id) : open(root))}
						style={({ pressed }) => [styles.tile, { width: tileWidth }, pressed && styles.pressed]}>
						<View style={styles.tileIcon}>
							<Ionicons name={departmentIcon(root.slug)} size={24} color={colors.brand[700]} />
						</View>
						<AppText weight="semibold" color={colors.ink.strong}>
							{name(root)}
						</AppText>
						{address ? (
							<AppText variant="small" color={colors.ink.muted}>
								{t('browse.itemsCount', { count: root.productCount })}
							</AppText>
						) : null}
					</Pressable>
				))}
			</View>

			<BottomSheet
				visible={Boolean(current)}
				onClose={() => setOpenId(null)}
				title={current ? name(current) : ''}>
				{current ? (
					<ListGroup>
						<ListRow
							icon="apps-outline"
							title={t('browse.allProducts')}
							onPress={() => open(current)}
							last={kids.length === 0}
						/>
						{kids.map((k, i) => (
							<ListRow
								key={k.id}
								icon={departmentIcon(current.slug)}
								iconColor={colors.ink.muted}
								title={name(k)}
								{...(address ? { value: String(k.productCount) } : {})}
								onPress={() => open(k)}
								last={i === kids.length - 1}
							/>
						))}
					</ListGroup>
				) : null}
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
	tile: {
		minHeight: 112,
		gap: space[1],
		padding: space[3],
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
	pressed: { backgroundColor: colors.surface.tint },
	tileIcon: {
		width: 40,
		height: 40,
		borderRadius: radius.md,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
		marginBottom: space[1],
	},
});
