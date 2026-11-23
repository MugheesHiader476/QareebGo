/**
 * Shop → Products (docs/plan/10 §3.3): search, filter by status, each row with photo, name,
 * price (tap to edit) and an in-stock switch. "Add product" opens the < 60 s add flow.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR, type ProductView, toPaisa } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { api } from '@/api';
import { EmptyState } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Button,
	Chip,
	ChipRow,
	Divider,
	Header,
	IconButton,
	Notice,
	Screen,
	Skeleton,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PRODUCTS_QUERY } from '@/shop/queries';
import { colors, radius, shadow, space, typeStyle } from '@/theme';

const FILTERS = ['all', 'ACTIVE', 'PENDING_REVIEW', 'HIDDEN', 'REJECTED'] as const;
type Filter = (typeof FILTERS)[number];

export default function ProductsScreen() {
	const { t, lang, rtl } = useLang();
	const queryClient = useQueryClient();
	const [filter, setFilter] = useState<Filter>('all');
	const [q, setQ] = useState('');
	const [editing, setEditing] = useState<ProductView | null>(null);
	const list = useQuery({
		queryKey: [...PRODUCTS_QUERY, filter, q.trim()],
		queryFn: () =>
			api.products.list({
				limit: 50,
				...(filter === 'all' ? {} : { status: filter }),
				...(q.trim() ? { q: q.trim() } : {}),
			}),
	});

	const stock = useMutation({
		mutationFn: (item: { id: string; inStock: boolean }) => api.products.setStock([item]),
		onSettled: () => queryClient.invalidateQueries({ queryKey: PRODUCTS_QUERY }),
	});

	return (
		<Screen>
			<Header
				title={t('products.title')}
				{...(list.data ? { subtitle: t('products.count', { count: list.data.items.length }) } : {})}
				right={
					<IconButton
						icon="add"
						label={t('products.add')}
						color={colors.brand[600]}
						onPress={() => router.push('/shop-product/add')}
					/>
				}
			/>
			<View style={[styles.search, shadow.card]}>
				<Ionicons name="search" size={20} color={colors.ink.subtle} />
				<TextInput
					value={q}
					onChangeText={setQ}
					placeholder={t('products.search')}
					placeholderTextColor={colors.ink.subtle}
					maxLength={80}
					style={[
						styles.searchInput,
						typeStyle('body', lang),
						{ textAlign: rtl ? 'right' : 'left' },
					]}
				/>
			</View>
			<ChipRow>
				{FILTERS.map((f) => (
					<Chip
						key={f}
						label={t(`products.filters.${f}`)}
						selected={filter === f}
						onPress={() => setFilter(f)}
					/>
				))}
			</ChipRow>

			{list.isPending ? <Skeleton rows={4} height={84} /> : null}
			{list.isError ? <Notice tone="problem">{errorMessage(t, list.error)}</Notice> : null}
			{list.data && list.data.items.length === 0 ? (
				<EmptyState
					icon="cube-outline"
					title={t('products.empty')}
					action={{ label: t('products.add'), onPress: () => router.push('/shop-product/add') }}
				/>
			) : null}
			{list.data && list.data.items.length > 0 ? (
				<View style={[styles.list, shadow.card]}>
					{list.data.items.map((p, i) => (
						<View key={p.id}>
							{i > 0 ? <Divider /> : null}
							<Pressable
								accessibilityRole="button"
								onPress={() => setEditing(p)}
								style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
								{p.images[0]?.thumbUrl ? (
									<Image
										source={{ uri: p.images[0].thumbUrl }}
										style={styles.thumb}
										contentFit="cover"
									/>
								) : (
									<View style={[styles.thumb, styles.noThumb]}>
										<Ionicons name="image-outline" size={24} color={colors.ink.subtle} />
									</View>
								)}
								<View style={styles.flex}>
									<AppText weight="semibold" numberOfLines={2}>
										{lang === 'ur' && p.nameUr ? p.nameUr : p.name}
									</AppText>
									<AppText color={colors.ink.strong} weight="bold">
										{formatPKR(p.pricePaisa)}
										{p.unitLabel ? (
											<AppText
												variant="small"
												color={colors.ink.muted}>{`  ${p.unitLabel}`}</AppText>
										) : null}
									</AppText>
									<StatusLine product={p} />
								</View>
								<View style={styles.stock}>
									<Switch
										accessibilityLabel={t('products.inStock')}
										value={p.inStock}
										disabled={p.stockMode === 'TRACKED' || stock.isPending}
										trackColor={{ true: colors.brand[500], false: colors.surface.lineStrong }}
										thumbColor={colors.surface.DEFAULT}
										onValueChange={(inStock) => stock.mutate({ id: p.id, inStock })}
									/>
									<AppText
										variant="small"
										color={p.inStock ? colors.status.done.fg : colors.ink.muted}>
										{p.inStock ? t('products.inStock') : t('products.outOfStock')}
									</AppText>
								</View>
							</Pressable>
						</View>
					))}
				</View>
			) : null}

			{editing ? <EditSheet product={editing} onClose={() => setEditing(null)} /> : null}
		</Screen>
	);
}

function StatusLine({ product: p }: { product: ProductView }) {
	const { t } = useLang();
	if (p.status === 'PENDING_REVIEW')
		return (
			<AppText variant="small" color={colors.status.pending.fg}>
				{t('products.waiting')}
			</AppText>
		);
	if (p.status === 'REJECTED')
		return (
			<AppText variant="small" color={colors.status.problem.fg}>
				{t('products.rejected', { note: p.moderationNote ?? '' })}
			</AppText>
		);
	if (p.status === 'HIDDEN')
		return (
			<AppText variant="small" color={colors.ink.muted}>
				{t('products.hidden')}
			</AppText>
		);
	if (p.flagged)
		return (
			<AppText variant="small" color={colors.status.pending.fg}>
				{t('products.flagged')}
			</AppText>
		);
	return null;
}

/** Bottom sheet: change price, hide/show, remove. */
function EditSheet({ product, onClose }: { product: ProductView; onClose: () => void }) {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const [price, setPrice] = useState(String(product.pricePaisa / 100));
	const [confirmRemove, setConfirmRemove] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const run = async (call: () => Promise<unknown>) => {
		setBusy(true);
		setError(null);
		try {
			await call();
			await queryClient.invalidateQueries({ queryKey: PRODUCTS_QUERY });
			onClose();
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const savePrice = () => {
		const rupees = Number(price.replace(/,/g, ''));
		if (!Number.isFinite(rupees) || rupees < 1) return setError(t('products.priceInvalid'));
		void run(() => api.products.update(product.id, { pricePaisa: toPaisa(rupees) }));
	};

	return (
		<BottomSheet visible onClose={onClose} title={product.name}>
			<TextField
				testID="edit-price"
				label={t('products.price')}
				value={price}
				onChangeText={setPrice}
				keyboardType="decimal-pad"
				prefix="Rs"
				maxLength={10}
			/>
			<Button title={t('common.save')} icon="checkmark" loading={busy} onPress={savePrice} />
			{product.status === 'ACTIVE' || product.status === 'HIDDEN' ? (
				<Button
					kind="secondary"
					icon={product.status === 'HIDDEN' ? 'eye' : 'eye-off'}
					title={product.status === 'HIDDEN' ? t('products.show') : t('products.hide')}
					disabled={busy}
					onPress={() =>
						void run(() => api.products.update(product.id, { hidden: product.status !== 'HIDDEN' }))
					}
				/>
			) : null}
			<Button
				kind="danger"
				icon="trash"
				title={confirmRemove ? t('products.removeConfirm') : t('products.remove')}
				disabled={busy}
				onPress={() =>
					confirmRemove ? void run(() => api.products.archive(product.id)) : setConfirmRemove(true)
				}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
		</BottomSheet>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1, gap: 2 },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: 52,
		paddingHorizontal: space[4],
		borderRadius: 16,
		backgroundColor: colors.surface.DEFAULT,
	},
	searchInput: { flex: 1, color: colors.ink.strong, paddingVertical: space[2] },
	list: { borderRadius: 18, backgroundColor: colors.surface.DEFAULT, paddingHorizontal: space[3] },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		paddingVertical: space[3],
		minHeight: 72,
	},
	thumb: { width: 64, height: 64, borderRadius: radius.md },
	noThumb: { backgroundColor: colors.surface.soft, alignItems: 'center', justifyContent: 'center' },
	stock: { alignItems: 'center', minWidth: 64 },
});
