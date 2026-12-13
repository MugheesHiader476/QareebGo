/**
 * Shop → Products (docs/plan/10 §3.3): search, filter by status, each row with photo, name,
 * price (tap to edit) and an in-stock switch. "Add product" opens the < 60 s add flow.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR, type ProductView, toPaisa, LOW_STOCK_AT } from '@qareebgo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
	Header,
	Notice,
	Screen,
	Skeleton,
	TextField,
	type IconName,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { PRODUCTS_QUERY } from '@/shop/queries';
import { useStockQueue } from '@/shop/stock-queue';
import { sendStockChanges } from '@/shop/stock-sync';
import { colors, radius, space, typeStyle } from '@/theme';

const FILTERS = ['all', 'ACTIVE', 'PENDING_REVIEW', 'HIDDEN', 'REJECTED'] as const;
type Filter = (typeof FILTERS)[number];

export default function ProductsScreen() {
	const { t, lang, rtl } = useLang();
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

	// Stock switches go through the phone's queue first, so they work with a weak signal (D-106).
	const queued = useStockQueue((st) => st.pending);
	const offline = useStockQueue((st) => st.offline);
	const refused = useStockQueue((st) => st.refused);
	const waiting = Object.keys(queued).length;
	const setStock = (id: string, inStock: boolean) => {
		useStockQueue.getState().clearRefused();
		useStockQueue.getState().set(id, inStock);
		void sendStockChanges();
	};
	const addProduct = () => router.push('/shop-product/add');

	return (
		<Screen>
			<Header title={t('products.title')} />
			<View style={styles.countRow}>
				<AppText color={colors.ink.muted} style={styles.flex}>
					{list.data ? t('products.count', { count: list.data.items.length }) : ''}
				</AppText>
				<Button compact icon="add" title={t('products.add')} onPress={addProduct} />
			</View>
			<View style={styles.search}>
				<Ionicons name="search" size={20} color={colors.ink.muted} />
				<TextInput
					value={q}
					onChangeText={setQ}
					placeholder={t('products.search')}
					placeholderTextColor={colors.ink.subtle}
					accessibilityLabel={t('products.search')}
					maxLength={80}
					style={[
						styles.searchInput,
						typeStyle('body', lang),
						{ textAlign: rtl ? 'right' : 'left' },
					]}
				/>
			</View>
			<ChipRow wrap>
				{FILTERS.map((f) => (
					<Chip
						key={f}
						label={t(`products.filters.${f}`)}
						selected={filter === f}
						onPress={() => setFilter(f)}
					/>
				))}
			</ChipRow>

			{list.isPending ? <Skeleton rows={4} height={80} /> : null}
			{list.isError ? (
				<>
					<Notice tone="problem">{errorMessage(t, list.error)}</Notice>
					<Button
						kind="secondary"
						icon="refresh"
						title={t('common.retry')}
						onPress={() => void list.refetch()}
					/>
				</>
			) : null}
			{waiting > 0 && offline ? (
				<Notice tone="info">{t('products.waitingToSend', { count: waiting })}</Notice>
			) : null}
			{refused ? <Notice tone="problem">{errorMessage(t, refused)}</Notice> : null}
			{list.data && list.data.items.length === 0 ? (
				q.trim() || filter !== 'all' ? (
					<EmptyState
						icon={q.trim() ? 'search-outline' : 'filter-outline'}
						title={q.trim() ? t('products.emptySearch') : t('products.emptyFilter')}
					/>
				) : (
					<EmptyState icon="cube-outline" title={t('products.empty')} />
				)
			) : null}
			{list.data && list.data.items.length > 0 ? (
				<View style={styles.list}>
					{list.data.items.map((p, i) => {
						const name = lang === 'ur' && p.nameUr ? p.nameUr : p.name;
						const inStock = queued[p.id] ?? p.inStock;
						return (
							<View key={p.id} style={[styles.row, i > 0 && styles.rowLine]}>
								{/* Tap the photo, name or price to edit; the stock switch is its own target. */}
								<Pressable
									accessibilityRole="button"
									accessibilityHint={t('products.price')}
									onPress={() => setEditing(p)}
									style={({ pressed }) => [styles.edit, pressed && styles.pressed]}>
									{p.images[0]?.thumbUrl ? (
										<Image
											source={{ uri: p.images[0].thumbUrl }}
											style={styles.thumb}
											contentFit="cover"
											accessibilityIgnoresInvertColors
										/>
									) : (
										<View style={[styles.thumb, styles.noThumb]}>
											<Ionicons name="image-outline" size={22} color={colors.ink.muted} />
										</View>
									)}
									<View style={styles.flex}>
										<AppText weight="semibold" color={colors.ink.strong}>
											{name}
										</AppText>
										<AppText color={colors.ink.strong}>
											{formatPKR(p.pricePaisa)}
											{p.unitLabel ? (
												<AppText
													variant="small"
													color={colors.ink.muted}>{` · ${p.unitLabel}`}</AppText>
											) : null}
										</AppText>
										<StatusLine product={p} />
										{p.stockMode === 'TRACKED' &&
										p.stockQty !== null &&
										p.stockQty > 0 &&
										p.stockQty <= LOW_STOCK_AT ? (
											<AppText variant="small" weight="semibold" color={colors.status.pending.fg}>
												{t('products.lowLeft', { count: p.stockQty })}
											</AppText>
										) : null}
									</View>
								</Pressable>
								<View style={styles.stock}>
									<Switch
										accessibilityLabel={t('products.stockFor', { name })}
										value={inStock}
										disabled={p.stockMode === 'TRACKED'}
										trackColor={{ true: colors.brand[600], false: colors.surface.control }}
										thumbColor={colors.surface.DEFAULT}
										onValueChange={(value) => setStock(p.id, value)}
									/>
									<AppText
										variant="small"
										weight="semibold"
										color={inStock ? colors.status.done.fg : colors.ink.muted}
										center>
										{inStock ? t('products.inStock') : t('products.outOfStock')}
									</AppText>
									{p.id in queued ? (
										<AppText variant="small" color={colors.ink.muted} center>
											{t('products.notSentYet')}
										</AppText>
									) : null}
								</View>
							</View>
						);
					})}
				</View>
			) : null}

			{editing ? <EditSheet product={editing} onClose={() => setEditing(null)} /> : null}
		</Screen>
	);
}

/** Publication status in words — approval is never guessed from stock. */
function StatusLine({ product: p }: { product: ProductView }) {
	const { t } = useLang();
	const line = (text: string, tone: { fg: string }, icon: IconName) => (
		<View style={styles.status}>
			<Ionicons name={icon} size={14} color={tone.fg} />
			<AppText variant="small" weight="semibold" color={tone.fg} style={styles.shrink}>
				{text}
			</AppText>
		</View>
	);
	if (p.status === 'PENDING_REVIEW')
		return line(t('products.waiting'), colors.status.pending, 'time-outline');
	if (p.status === 'REJECTED')
		return line(
			t('products.rejected', { note: p.moderationNote ?? '' }),
			colors.status.problem,
			'close-circle-outline',
		);
	if (p.status === 'HIDDEN')
		return line(t('products.hidden'), { fg: colors.ink.muted }, 'eye-off-outline');
	if (p.flagged) return line(t('products.flagged'), colors.status.pending, 'flag-outline');
	if (p.status === 'ACTIVE') return line(t('products.live'), colors.status.done, 'radio-button-on');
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
	countRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginTop: -space[2] },
	flex: { flex: 1, gap: 2 },
	shrink: { flexShrink: 1 },
	pressed: { backgroundColor: colors.surface.tint },
	search: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: 52,
		paddingHorizontal: space[4],
		borderRadius: radius.control,
		borderWidth: 1,
		borderColor: colors.surface.control,
		backgroundColor: colors.surface.DEFAULT,
	},
	searchInput: { flex: 1, color: colors.ink.strong, paddingVertical: space[2] },
	list: {
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
		overflow: 'hidden',
	},
	row: { flexDirection: 'row', alignItems: 'center', minHeight: 80 },
	rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.surface.lineStrong },
	edit: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		paddingVertical: space[3],
		paddingStart: space[3],
		paddingEnd: space[2],
		alignSelf: 'stretch',
	},
	thumb: { width: 56, height: 56, borderRadius: radius.md },
	noThumb: { backgroundColor: colors.surface.tint, alignItems: 'center', justifyContent: 'center' },
	status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
	stock: {
		alignItems: 'center',
		justifyContent: 'center',
		gap: 2,
		minWidth: 76,
		minHeight: 56,
		paddingEnd: space[3],
		paddingStart: space[1],
	},
});
