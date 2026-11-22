/**
 * Buyer → Categories: main categories that have products in the buyer's district; tap one to see
 * its sub-categories, then the items.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CategoryView } from '@qareebgo/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { useDeliveryAddress } from '@/buyer/point';
import { EmptyState } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space, touch } from '@/theme';

export default function CategoriesScreen() {
	const { t, lang, rtl } = useLang();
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
	const open = (c: CategoryView) =>
		router.push({ pathname: '/browse/category/[id]', params: { id: c.id, title: name(c) } });

	return (
		<Screen>
			<ModeBadge mode="buyer" />
			<Header title={t('tabs.categories')} />
			{tree.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{tree.isError ? <Notice tone="problem">{errorMessage(t, tree.error)}</Notice> : null}
			{tree.data && roots.length === 0 ? (
				<EmptyState
					icon="grid-outline"
					title={t('browse.noShopsTitle')}
					body={t('browse.noShopsBody')}
				/>
			) : null}
			{roots.map((root) => {
				const expanded = openId === root.id;
				const kids = childrenOf(root.id);
				return (
					<View key={root.id} style={styles.group}>
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ expanded }}
							onPress={() => (kids.length ? setOpenId(expanded ? null : root.id) : open(root))}
							style={styles.row}>
							<AppText weight="semibold" style={styles.flex}>
								{name(root)}
							</AppText>
							{address ? (
								<AppText variant="small" color={colors.ink.muted}>
									{String(root.productCount)}
								</AppText>
							) : null}
							<Ionicons
								name={expanded ? 'chevron-up' : rtl ? 'chevron-back' : 'chevron-forward'}
								size={20}
								color={colors.ink.muted}
							/>
						</Pressable>
						{expanded ? (
							<View style={styles.kids}>
								<Pressable accessibilityRole="button" onPress={() => open(root)} style={styles.kid}>
									<AppText weight="semibold" color={colors.brand[700]}>
										{t('browse.allProducts')}
									</AppText>
								</Pressable>
								{kids.map((k) => (
									<Pressable
										key={k.id}
										accessibilityRole="button"
										onPress={() => open(k)}
										style={styles.kid}>
										<AppText style={styles.flex}>{name(k)}</AppText>
										{address ? (
											<AppText variant="small" color={colors.ink.muted}>
												{String(k.productCount)}
											</AppText>
										) : null}
									</Pressable>
								))}
							</View>
						) : null}
					</View>
				);
			})}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	group: {
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
		overflow: 'hidden',
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		backgroundColor: colors.surface.DEFAULT,
	},
	kids: { backgroundColor: colors.surface.tint },
	kid: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: touch.min,
		paddingHorizontal: space[6],
		borderTopWidth: 1,
		borderTopColor: colors.surface.line,
	},
});
