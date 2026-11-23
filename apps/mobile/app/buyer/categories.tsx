/**
 * Buyer → Categories: main categories that have products in the buyer's district; tap one to see
 * its sub-categories, then the items.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CategoryView } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { useDeliveryAddress } from '@/buyer/point';
import { EmptyState } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Header,
	ListGroup,
	ListRow,
	Notice,
	Screen,
	Skeleton,
	type IconName,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, shadow, space } from '@/theme';

/** One clear picture per department so people find their aisle without reading. */
const ICONS: Record<string, IconName> = {
	grocery: 'basket-outline',
	'fresh-food': 'nutrition-outline',
	household: 'home-outline',
	'personal-care': 'sparkles-outline',
	health: 'medkit-outline',
	'clothing-shoes': 'shirt-outline',
	'mobiles-electronics': 'phone-portrait-outline',
	'home-appliances': 'tv-outline',
	furniture: 'bed-outline',
	'hardware-building': 'hammer-outline',
	agriculture: 'leaf-outline',
	livestock: 'paw-outline',
	'stationery-school': 'book-outline',
	'kids-toys': 'happy-outline',
	'bike-auto': 'car-sport-outline',
};

/** Categories — "Explore": every department as a picture tile; tap to pick an aisle. */
export default function CategoriesScreen() {
	const { t, lang } = useLang();
	const { address } = useDeliveryAddress();
	const [openId, setOpenId] = useState<string | null>(null);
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
			{tree.isError ? <Notice tone="problem">{errorMessage(t, tree.error)}</Notice> : null}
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
						style={({ pressed }) => [styles.tile, shadow.card, pressed && styles.pressed]}>
						<View style={styles.tileIcon}>
							<Ionicons
								name={ICONS[root.slug] ?? 'pricetag-outline'}
								size={26}
								color={colors.brand[700]}
							/>
						</View>
						<AppText weight="bold" color={colors.ink.strong} numberOfLines={2}>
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
								icon={ICONS[current.slug] ?? 'pricetag-outline'}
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
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: space[3],
	},
	tile: {
		width: '48%',
		minHeight: 132,
		gap: space[2],
		padding: space[4],
		borderRadius: 18,
		backgroundColor: colors.surface.DEFAULT,
	},
	pressed: { opacity: 0.88, transform: [{ scale: 0.98 }] },
	tileIcon: {
		width: 48,
		height: 48,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
		marginBottom: space[1],
	},
});
