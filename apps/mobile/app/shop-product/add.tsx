/**
 * Add product in under a minute (docs/plan/10 §3.3, 07 §2):
 *   1. type the name (or scan the barcode)
 *   2. tap one of 3 suggested categories — or the known catalog item — or "Something else"
 *   3. price, unit, stock, optional photo → save
 * The final category choice is sent back with the suggestion id, so suggestions improve.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import {
	type CategorySuggestion,
	type CategoryView,
	type MasterProductView,
	type SuggestCategoryResponse,
	searchKey,
	toPaisa,
} from '@qareebgo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { api } from '@/api';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Header,
	Notice,
	Screen,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { CATEGORIES_QUERY, PRODUCTS_QUERY } from '@/shop/queries';
import { colors, radius, space } from '@/theme';
import { PhotoError, type TakenPhoto, takePhoto, uploadPhoto } from '@/upload';

type Phase = 'name' | 'category' | 'details';
type Chosen = { id: string; nameEn: string; nameUr: string; isRestricted: boolean };

export default function AddProductScreen() {
	const { t, lang } = useLang();
	const queryClient = useQueryClient();
	const [phase, setPhase] = useState<Phase>('name');
	const [name, setName] = useState('');
	const [suggestion, setSuggestion] = useState<SuggestCategoryResponse | null>(null);
	const [master, setMaster] = useState<MasterProductView | null>(null);
	const [category, setCategory] = useState<Chosen | null>(null);
	const [browse, setBrowse] = useState(false);
	const [scanning, setScanning] = useState(false);
	const [price, setPrice] = useState('');
	const [unit, setUnit] = useState('');
	const [inStock, setInStock] = useState(true);
	const [photo, setPhoto] = useState<TakenPhoto | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const label = (c: { nameEn: string; nameUr: string }) => (lang === 'ur' ? c.nameUr : c.nameEn);

	const askSuggestions = async (barcode?: string) => {
		const text = name.trim();
		if (text.length < 2 && !barcode) return setError(t('addProduct.nameInvalid'));
		setBusy(true);
		setError(null);
		try {
			const result = await api.catalog.suggestCategory({
				text: text.length >= 2 ? text : 'item',
				...(barcode ? { barcode } : {}),
			});
			setSuggestion(result);
			setPhase('category');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const onScanned = async (barcode: string) => {
		setScanning(false);
		setBusy(true);
		setError(null);
		try {
			const [found] = await api.catalog.masterProducts({ barcode });
			if (!found) {
				setError(t('addProduct.scanNotFound'));
				return;
			}
			setName(found.nameEn);
			const result = await api.catalog.suggestCategory({ text: found.nameEn, barcode });
			setSuggestion(result);
			setPhase('category');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const useMaster = (m: MasterProductView, s: CategorySuggestion | undefined) => {
		setMaster(m);
		setName(lang === 'ur' && m.nameUr ? m.nameUr : m.nameEn);
		if (m.unitLabel) setUnit(m.unitLabel);
		setCategory(
			s
				? { id: s.categoryId, nameEn: s.nameEn, nameUr: s.nameUr, isRestricted: s.isRestricted }
				: null,
		);
		setPhase(s ? 'details' : 'category');
	};

	const choose = (c: Chosen) => {
		setCategory(c);
		setBrowse(false);
		setPhase('details');
	};

	const save = async () => {
		const rupees = Number(price.replace(/,/g, ''));
		if (!Number.isFinite(rupees) || rupees < 1) return setError(t('products.priceInvalid'));
		if (!category) return setPhase('category');
		setBusy(true);
		setError(null);
		try {
			const imageFileIds = photo ? [(await uploadPhoto(photo, 'PRODUCT_IMAGE')).id] : undefined;
			await api.products.create({
				name: master ? master.nameEn : name.trim(),
				...(master?.nameUr ? { nameUr: master.nameUr } : {}),
				categoryId: category.id,
				pricePaisa: toPaisa(rupees),
				inStock,
				...(unit.trim() ? { unitLabel: unit.trim() } : {}),
				...(master ? { masterProductId: master.id } : {}),
				...(suggestion ? { suggestionId: suggestion.suggestionId } : {}),
				...(imageFileIds ? { imageFileIds } : {}),
			});
			await queryClient.invalidateQueries({ queryKey: PRODUCTS_QUERY });
			router.back();
		} catch (e) {
			setError(e instanceof PhotoError ? t(`errors.${e.code}`) : errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const addPhoto = async (fromGallery: boolean) => {
		setError(null);
		try {
			setPhoto(await takePhoto({ allowGallery: fromGallery }));
		} catch (e) {
			if (!(e instanceof PhotoError && e.code === 'CANCELLED'))
				setError(e instanceof PhotoError ? t(`errors.${e.code}`) : errorMessage(t, e));
		}
	};

	return (
		<Screen>
			<Header
				title={t(
					phase === 'name'
						? 'addProduct.whatTitle'
						: phase === 'category'
							? 'addProduct.categoryTitle'
							: 'addProduct.priceTitle',
				)}
				onBack={() =>
					phase === 'name' ? router.back() : setPhase(phase === 'details' ? 'category' : 'name')
				}
			/>

			{phase === 'name' ? (
				<>
					<TextField
						testID="product-name"
						label={t('addProduct.name')}
						value={name}
						onChangeText={setName}
						placeholder={t('addProduct.namePlaceholder')}
						maxLength={120}
						autoFocus
						returnKeyType="next"
						onSubmitEditing={() => void askSuggestions()}
					/>
					<Button
						testID="name-next"
						title={t('shopOnboarding.next')}
						icon="arrow-forward"
						loading={busy}
						onPress={() => void askSuggestions()}
					/>
					<Button
						kind="secondary"
						icon="barcode"
						title={t('addProduct.scan')}
						disabled={busy}
						onPress={() => setScanning(true)}
					/>
				</>
			) : null}

			{phase === 'category' && suggestion ? (
				<>
					<Card style={styles.nameCard}>
						<AppText weight="semibold">{name}</AppText>
					</Card>
					{suggestion.masterProduct ? (
						<Card style={styles.master}>
							<AppText variant="label">{t('addProduct.masterTitle')}</AppText>
							<View style={styles.masterRow}>
								{suggestion.masterProduct.imageUrl ? (
									<Image
										source={{ uri: suggestion.masterProduct.imageUrl }}
										style={styles.masterImage}
										contentFit="cover"
									/>
								) : null}
								<View style={styles.flex}>
									<AppText weight="semibold">
										{lang === 'ur' && suggestion.masterProduct.nameUr
											? suggestion.masterProduct.nameUr
											: suggestion.masterProduct.nameEn}
									</AppText>
									{suggestion.masterProduct.unitLabel ? (
										<AppText color={colors.ink.muted}>{suggestion.masterProduct.unitLabel}</AppText>
									) : null}
								</View>
							</View>
							<Button
								testID="use-master"
								icon="checkmark-circle"
								title={t('addProduct.useItem')}
								onPress={() =>
									useMaster(
										suggestion.masterProduct as MasterProductView,
										suggestion.suggestions.find(
											(s) => s.categoryId === suggestion.masterProduct?.categoryId,
										),
									)
								}
							/>
						</Card>
					) : null}
					{suggestion.suggestions.map((s, i) => (
						<Pressable
							key={s.categoryId}
							testID={`suggestion-${i}`}
							accessibilityRole="button"
							onPress={() =>
								choose({
									id: s.categoryId,
									nameEn: s.nameEn,
									nameUr: s.nameUr,
									isRestricted: s.isRestricted,
								})
							}
							style={[styles.suggestion, i === 0 && styles.suggestionFirst]}>
							<Ionicons name="pricetag" size={24} color={colors.brand[600]} />
							<View style={styles.flex}>
								<AppText weight="semibold">{label(s)}</AppText>
								<AppText variant="small" color={colors.ink.muted}>
									{lang === 'ur' ? s.nameEn : s.nameUr}
								</AppText>
							</View>
							<Ionicons
								name={lang === 'ur' ? 'chevron-back' : 'chevron-forward'}
								size={22}
								color={colors.ink.subtle}
							/>
						</Pressable>
					))}
					<Button
						testID="something-else"
						kind="secondary"
						icon="grid"
						title={t('addProduct.somethingElse')}
						onPress={() => setBrowse(true)}
					/>
				</>
			) : null}

			{phase === 'details' && category ? (
				<>
					<Card style={styles.nameCard}>
						<AppText weight="semibold">{name}</AppText>
						<View style={styles.inline}>
							<AppText color={colors.ink.muted}>{label(category)}</AppText>
							<Pressable accessibilityRole="button" onPress={() => setPhase('category')}>
								<AppText weight="semibold" color={colors.brand[600]}>
									{t('addProduct.change')}
								</AppText>
							</Pressable>
						</View>
					</Card>
					{category.isRestricted ? <Notice tone="info">{t('addProduct.restricted')}</Notice> : null}
					<TextField
						testID="product-price"
						label={t('products.price')}
						value={price}
						onChangeText={setPrice}
						keyboardType="decimal-pad"
						prefix="Rs"
						maxLength={10}
						autoFocus
					/>
					<TextField
						label={t('addProduct.unit')}
						value={unit}
						onChangeText={setUnit}
						maxLength={30}
					/>
					<View style={styles.inline}>
						<AppText weight="semibold">
							{inStock ? t('products.inStock') : t('products.outOfStock')}
						</AppText>
						<Switch
							value={inStock}
							onValueChange={setInStock}
							trackColor={{ true: colors.brand[500], false: colors.surface.lineStrong }}
							thumbColor={colors.surface.DEFAULT}
						/>
					</View>
					{photo ? (
						<View style={styles.inline}>
							<Image source={{ uri: photo.uri }} style={styles.masterImage} contentFit="cover" />
							<AppText color={colors.status.done.fg}>{t('addProduct.photoAdded')}</AppText>
						</View>
					) : null}
					<View style={styles.photoButtons}>
						<View style={styles.flex}>
							<Button
								kind="secondary"
								compact
								icon="camera"
								title={t('addProduct.photo')}
								disabled={busy}
								onPress={() => void addPhoto(false)}
							/>
						</View>
						<View style={styles.flex}>
							<Button
								kind="secondary"
								compact
								icon="images"
								title={t('addProduct.photoGallery')}
								disabled={busy}
								onPress={() => void addPhoto(true)}
							/>
						</View>
					</View>
					<Button
						testID="save-product"
						icon="checkmark-circle"
						title={t('addProduct.save')}
						loading={busy}
						onPress={() => void save()}
					/>
				</>
			) : null}

			{error ? <Notice tone="problem">{error}</Notice> : null}
			{browse ? <CategoryBrowser onClose={() => setBrowse(false)} onChoose={choose} /> : null}
			{scanning ? (
				<BarcodeScanner
					onClose={() => setScanning(false)}
					onScanned={(code) => void onScanned(code)}
				/>
			) : null}
		</Screen>
	);
}

/** "Something else": every leaf category, searchable in Urdu, English and Roman Urdu. */
function CategoryBrowser({
	onClose,
	onChoose,
}: {
	onClose: () => void;
	onChoose: (c: Chosen) => void;
}) {
	const { t, lang } = useLang();
	// The whole tree (no district → no product counts needed here); cached for 10 minutes.
	const tree = useQuery({
		queryKey: CATEGORIES_QUERY,
		queryFn: () => api.catalog.categories(),
		staleTime: 10 * 60_000,
	});
	const [q, setQ] = useState('');
	const items = useMemo(() => {
		const all = tree.data?.items ?? [];
		const departments = new Map(all.filter((c) => c.level === 1).map((c) => [c.path, c]));
		const key = searchKey(q);
		return all
			.filter((c) => c.level === 3)
			.filter(
				(c) => !key || searchKey(`${c.nameEn} ${c.nameUr} ${c.nameRoman ?? ''}`).includes(key),
			)
			.map((c) => ({ leaf: c, dept: departments.get(c.path.split('.')[0] ?? '') }))
			.slice(0, 60);
	}, [tree.data, q]);
	const name = (c: CategoryView | undefined) => (c ? (lang === 'ur' ? c.nameUr : c.nameEn) : '');

	return (
		<BottomSheet visible onClose={onClose} title={t('addProduct.browseTitle')}>
			<TextField
				label={t('addProduct.searchCategories')}
				value={q}
				onChangeText={setQ}
				maxLength={40}
			/>
			<ScrollView style={styles.browseList} keyboardShouldPersistTaps="handled">
				{items.map(({ leaf, dept }) => (
					<Pressable
						key={leaf.id}
						accessibilityRole="button"
						onPress={() =>
							onChoose({
								id: leaf.id,
								nameEn: leaf.nameEn,
								nameUr: leaf.nameUr,
								isRestricted: leaf.isRestricted,
							})
						}
						style={styles.browseRow}>
						<AppText weight="semibold">{name(leaf)}</AppText>
						<AppText variant="small" color={colors.ink.muted}>
							{name(dept)}
						</AppText>
					</Pressable>
				))}
			</ScrollView>
		</BottomSheet>
	);
}

/** Full-screen camera that reads shop barcodes (EAN/UPC/Code-128). */
function BarcodeScanner({
	onClose,
	onScanned,
}: {
	onClose: () => void;
	onScanned: (code: string) => void;
}) {
	const { t } = useLang();
	const [permission, requestPermission] = useCameraPermissions();
	const done = useRef(false);
	return (
		<Modal visible animationType="slide" onRequestClose={onClose}>
			<View style={styles.scanner}>
				{permission?.granted ? (
					<CameraView
						style={StyleSheet.absoluteFill}
						facing="back"
						barcodeScannerSettings={{
							barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
						}}
						onBarcodeScanned={({ data }) => {
							if (done.current || !/^\d{8,14}$/.test(data)) return;
							done.current = true;
							onScanned(data);
						}}
					/>
				) : (
					<View style={styles.scannerAsk}>
						<AppText center color={colors.ink.inverse}>
							{t('errors.CAMERA_PERMISSION')}
						</AppText>
						<Button
							title={t('common.continue')}
							icon="camera"
							onPress={() => void requestPermission()}
						/>
					</View>
				)}
				<View style={styles.scannerBar}>
					<AppText center color={colors.ink.inverse} weight="semibold">
						{t('addProduct.scanTitle')}
					</AppText>
					<Button kind="secondary" title={t('common.cancel')} icon="close" onPress={onClose} />
				</View>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	nameCard: { gap: space[1] },
	inline: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: space[3],
	},
	master: { gap: space[3], borderWidth: 2, borderColor: colors.brand[500] },
	masterRow: { flexDirection: 'row', gap: space[3], alignItems: 'center' },
	masterImage: { width: 64, height: 64, borderRadius: radius.md },
	suggestion: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: 64,
		padding: space[4],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
	suggestionFirst: { borderColor: colors.brand[500], borderWidth: 2 },
	photoButtons: { flexDirection: 'row', gap: space[2] },
	browseList: { maxHeight: 420 },
	browseRow: {
		minHeight: 52,
		justifyContent: 'center',
		paddingVertical: space[2],
		borderBottomWidth: 1,
		borderBottomColor: colors.surface.line,
	},
	scanner: { flex: 1, backgroundColor: '#000' },
	scannerAsk: { flex: 1, justifyContent: 'center', padding: space[6], gap: space[4] },
	scannerBar: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		padding: space[6],
		gap: space[3],
		backgroundColor: 'rgba(0,0,0,0.55)',
	},
});
