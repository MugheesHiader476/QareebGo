/**
 * "Open your shop" wizard (docs/plan/10 §3.3), 6 steps + review:
 *   1 shop info → 2 GPS at the shop → 3 shop-front photo → 4 CNIC (number, name, birth date,
 *   front & back photos) → 5 selfie with CNIC → 6 payout account → review & submit.
 * Every step saves to the server at once, so the owner can stop and continue later.
 * Screenshots are blocked on this screen (FLAG_SECURE) because it shows identity documents.
 */
import { type DocType, type MyShopResponse, SHOP_TYPES, type ShopType } from '@qareebgo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePreventScreenCapture } from 'expo-screen-capture';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AppText, Button, Card, Chip, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { SHOP_QUERY } from '@/shop/queries';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';
import { colors, space } from '@/theme';

const STEPS = ['info', 'location', 'shopPhoto', 'cnic', 'selfie', 'payout', 'review'] as const;
type Step = (typeof STEPS)[number];
type T = ReturnType<typeof useLang>['t'];

const photoError = (t: T, e: unknown) =>
	e instanceof PhotoError
		? e.code === 'CANCELLED'
			? null
			: t(`errors.${e.code}`)
		: errorMessage(t, e);

export default function ShopWizard() {
	usePreventScreenCapture('shop-kyc');
	const { t } = useLang();
	const queryClient = useQueryClient();
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	const [step, setStep] = useState<Step>('info');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pendingInfo, setPendingInfo] = useState<PendingInfo | null>(null);

	// Continue where the owner stopped: the first step with something missing.
	useEffect(() => {
		const v = shop.data?.verification;
		if (!shop.data?.shop || !v) return;
		const m = v.missing;
		const first: Step = m.some((x) => x.endsWith('SHOP_FRONT') || x === 'shopPhotoLocation')
			? 'shopPhoto'
			: m.some(
						(x) =>
							x.startsWith('cnic') ||
							x === 'fullNameOnCnic' ||
							x === 'dateOfBirth' ||
							x.endsWith('CNIC_FRONT') ||
							x.endsWith('CNIC_BACK'),
				  )
				? 'cnic'
				: m.some((x) => x.endsWith('SELFIE_WITH_CNIC'))
					? 'selfie'
					: m.includes('payout')
						? 'payout'
						: 'review';
		setStep(first);
		// Only once, when the data first arrives (not after every save).
	}, [shop.isSuccess]);

	if (shop.isPending) {
		return (
			<Screen scroll={false} style={styles.center}>
				<ActivityIndicator color={colors.brand[600]} />
			</Screen>
		);
	}

	if (shop.isError || !shop.data) {
		return (
			<Screen>
				<Header title={t('shopOnboarding.title')} onBack={() => router.back()} />
				<Notice tone="problem">{errorMessage(t, shop.error)}</Notice>
				<Button title={t('common.retry')} icon="refresh" onPress={() => void shop.refetch()} />
			</Screen>
		);
	}

	const data = shop.data;
	const index = STEPS.indexOf(step);
	const go = (next: Step) => {
		setError(null);
		setStep(next);
	};
	const back = () => (index === 0 ? router.back() : go(STEPS[index - 1] as Step));

	/** Runs a save; on success stores the server's answer and moves on. */
	const save = async (call: () => Promise<MyShopResponse>, next?: Step) => {
		setBusy(true);
		setError(null);
		try {
			queryClient.setQueryData(SHOP_QUERY, await call());
			if (next) go(next);
			return true;
		} catch (e) {
			setError(errorMessage(t, e));
			return false;
		} finally {
			setBusy(false);
		}
	};

	const props = { t, data, busy, setBusy, setError, save, go, pendingInfo, setPendingInfo };

	return (
		<Screen>
			<Header
				title={t(`shopOnboarding.${STEP_TITLES[step]}`)}
				subtitle={
					step === 'review'
						? undefined
						: t('shopOnboarding.step', { step: index + 1, total: STEPS.length - 1 })
				}
				onBack={back}
			/>
			<View style={styles.progress}>
				{STEPS.slice(0, -1).map((s, i) => (
					<View
						key={s}
						style={[
							styles.dot,
							{ backgroundColor: i <= index ? colors.brand[600] : colors.surface.line },
						]}
					/>
				))}
			</View>
			{step === 'info' ? <InfoStep {...props} /> : null}
			{step === 'location' ? <LocationStep {...props} /> : null}
			{step === 'shopPhoto' ? (
				<PhotoStep
					{...props}
					docTypes={['SHOP_FRONT']}
					body={t('shopOnboarding.photos.shopBody')}
					withLocation
					next="cnic"
				/>
			) : null}
			{step === 'cnic' ? <CnicStep {...props} /> : null}
			{step === 'selfie' ? (
				<PhotoStep
					{...props}
					docTypes={['SELFIE_WITH_CNIC']}
					body={t('shopOnboarding.photos.selfieBody')}
					front
					next="payout"
				/>
			) : null}
			{step === 'payout' ? <PayoutStep {...props} /> : null}
			{step === 'review' ? <ReviewStep {...props} /> : null}
			{error ? <Notice tone="problem">{error}</Notice> : null}
		</Screen>
	);
}

const STEP_TITLES: Record<Step, string> = {
	info: 'info.title',
	location: 'location.title',
	shopPhoto: 'photos.shopTitle',
	cnic: 'cnic.title',
	selfie: 'photos.selfieTitle',
	payout: 'payout.title',
	review: 'review.title',
};

type StepProps = {
	t: T;
	data: MyShopResponse;
	busy: boolean;
	setBusy: (b: boolean) => void;
	setError: (e: string | null) => void;
	save: (call: () => Promise<MyShopResponse>, next?: Step) => Promise<boolean>;
	go: (s: Step) => void;
	pendingInfo: PendingInfo | null;
	setPendingInfo: (info: PendingInfo) => void;
};

/** Step 1 details, kept in the wizard (not module memory, so a logout forgets them) until step 2 creates the draft. */
type PendingInfo = { name: string; nameUr: string; shopType: ShopType | null; phone: string };

function InfoStep({ t, data, busy, save, go, pendingInfo, setPendingInfo }: StepProps) {
	const s = data.shop;
	const [name, setName] = useState(s?.name ?? pendingInfo?.name ?? '');
	const [nameUr, setNameUr] = useState(s?.nameUr ?? pendingInfo?.nameUr ?? '');
	const [shopType, setShopType] = useState<ShopType | null>(
		(s?.shopType as ShopType | null) ?? pendingInfo?.shopType ?? null,
	);
	const [phone, setPhone] = useState(
		s?.phonePublic ? `0${s.phonePublic.slice(3)}` : (pendingInfo?.phone ?? ''),
	);
	const [invalid, setInvalid] = useState<string | null>(null);

	const next = () => {
		if (name.trim().length < 2) return setInvalid(t('shopOnboarding.info.nameInvalid'));
		if (!shopType) return setInvalid(t('shopOnboarding.info.typeInvalid'));
		setInvalid(null);
		setPendingInfo({ name: name.trim(), nameUr: nameUr.trim(), shopType, phone: phone.trim() });
		if (!s) return go('location');
		void save(
			() =>
				api.shop.update({
					name: name.trim(),
					nameUr: nameUr.trim() || null,
					shopType,
					phonePublic: phone.trim() || null,
				}),
			'location',
		);
	};

	return (
		<>
			<TextField
				testID="shop-name"
				label={t('shopOnboarding.info.name')}
				value={name}
				onChangeText={setName}
				placeholder={t('shopOnboarding.info.namePlaceholder')}
				maxLength={80}
			/>
			<TextField
				label={t('shopOnboarding.info.nameUr')}
				value={nameUr}
				onChangeText={setNameUr}
				maxLength={80}
			/>
			<AppText variant="label">{t('shopOnboarding.info.type')}</AppText>
			<View style={styles.chips}>
				{SHOP_TYPES.map((type) => (
					<Chip
						key={type}
						label={t(`shopOnboarding.types.${type}`)}
						selected={shopType === type}
						onPress={() => setShopType(type)}
					/>
				))}
			</View>
			<TextField
				label={t('shopOnboarding.info.phone')}
				value={phone}
				onChangeText={setPhone}
				keyboardType="phone-pad"
				placeholder="0300 1234567"
				maxLength={16}
			/>
			{invalid ? <Notice tone="problem">{invalid}</Notice> : null}
			<Button
				testID="info-next"
				title={t('shopOnboarding.next')}
				icon="arrow-forward"
				loading={busy}
				onPress={next}
			/>
		</>
	);
}

// Step 2 — GPS at the shop. Creates the draft the first time.
function LocationStep({ t, data, busy, setBusy, setError, save, pendingInfo }: StepProps) {
	const s = data.shop;
	const [point, setPoint] = useState<{ lat: number; lng: number } | null>(
		s ? { lat: s.lat, lng: s.lng } : null,
	);
	const [landmark, setLandmark] = useState(s?.landmarkText ?? '');

	const locate = async () => {
		setBusy(true);
		setError(null);
		try {
			const permission = await Location.requestForegroundPermissionsAsync();
			if (!permission.granted) return setError(t('location.permissionDenied'));
			const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
			setPoint({ lat: position.coords.latitude, lng: position.coords.longitude });
		} catch {
			setError(t('location.gpsFailed'));
		} finally {
			setBusy(false);
		}
	};

	const next = () => {
		if (!point) return;
		if (landmark.trim().length < 3) return setError(t('location.landmarkInvalid'));
		if (s) {
			void save(
				() => api.shop.update({ lat: point.lat, lng: point.lng, landmarkText: landmark.trim() }),
				'shopPhoto',
			);
			return;
		}
		const info = pendingInfo;
		if (!info?.shopType) return setError(t('shopOnboarding.info.typeInvalid'));
		void save(
			() =>
				api.shop.start({
					name: info.name,
					...(info.nameUr ? { nameUr: info.nameUr } : {}),
					shopType: info.shopType as ShopType,
					...(info.phone ? { phonePublic: info.phone } : {}),
					landmarkText: landmark.trim(),
					lat: point.lat,
					lng: point.lng,
				}),
			'shopPhoto',
		);
	};

	return (
		<>
			<AppText color={colors.ink.muted}>{t('shopOnboarding.location.body')}</AppText>
			<Button
				testID="shop-locate"
				kind={point ? 'secondary' : 'primary'}
				icon="locate"
				title={t('shopOnboarding.location.button')}
				loading={busy && !point}
				onPress={() => void locate()}
			/>
			{point ? <Notice tone="success">{t('shopOnboarding.location.found')}</Notice> : null}
			{point ? (
				<>
					<TextField
						label={t('shopOnboarding.location.landmark')}
						value={landmark}
						onChangeText={setLandmark}
						placeholder={t('location.landmarkPlaceholder')}
						maxLength={200}
					/>
					<Button
						testID="location-next"
						title={t('shopOnboarding.next')}
						icon="arrow-forward"
						loading={busy}
						onPress={next}
					/>
				</>
			) : null}
		</>
	);
}

/** One or more KYC photos taken with the camera, uploaded and attached at once. */
function PhotoStep({
	t,
	data,
	busy,
	setBusy,
	setError,
	save,
	go,
	docTypes,
	body,
	front,
	withLocation,
	next,
	children,
	onNext,
}: StepProps & {
	docTypes: DocType[];
	body: string;
	front?: boolean;
	withLocation?: boolean;
	next: Step;
	children?: React.ReactNode;
	onNext?: () => Promise<boolean>;
}) {
	const [working, setWorking] = useState<DocType | null>(null);
	const docs = data.verification?.documents ?? [];

	const capture = async (docType: DocType) => {
		setWorking(docType);
		setBusy(true);
		setError(null);
		try {
			const photo = await takePhoto({ front, withLocation });
			const file = await uploadPhoto(photo, 'KYC');
			await save(() =>
				api.shop.attachDocument({
					docType: docType as 'SHOP_FRONT',
					fileId: file.id,
					...(photo.location
						? {
								capturedLat: photo.location.lat,
								capturedLng: photo.location.lng,
								capturedAt: photo.location.at,
							}
						: {}),
				}),
			);
		} catch (e) {
			setError(photoError(t, e));
		} finally {
			setWorking(null);
			setBusy(false);
		}
	};

	// A photo the server rejected (blurry, too small) does not count: it must be taken again.
	const done = docTypes.every((d) =>
		docs.some((doc) => doc.docType === d && doc.fileStatus !== 'REJECTED'),
	);

	return (
		<>
			<AppText color={colors.ink.muted}>{body}</AppText>
			{children}
			{docTypes.map((docType) => {
				const doc = docs.find((d) => d.docType === docType);
				return (
					<Card key={docType} style={styles.photoCard}>
						<AppText variant="label">{t(`shopOnboarding.docs.${docType}`)}</AppText>
						{working === docType ? (
							<AppText color={colors.ink.muted}>{t('shopOnboarding.photos.uploading')}</AppText>
						) : doc ? (
							<Notice tone={doc.fileStatus === 'REJECTED' ? 'problem' : 'success'}>
								{doc.fileStatus === 'REJECTED'
									? t('errors.PHOTO_REJECTED')
									: t('shopOnboarding.photos.ready')}
							</Notice>
						) : null}
						<Button
							testID={`photo-${docType}`}
							kind={doc ? 'secondary' : 'primary'}
							icon="camera"
							title={doc ? t('shopOnboarding.photos.retake') : t('shopOnboarding.photos.take')}
							loading={working === docType}
							disabled={busy && working !== docType}
							onPress={() => void capture(docType)}
						/>
					</Card>
				);
			})}
			<Button
				testID={`next-${next}`}
				title={t('shopOnboarding.next')}
				icon="arrow-forward"
				disabled={!done || busy}
				onPress={() => void (onNext ? onNext().then((ok) => ok && go(next)) : go(next))}
			/>
		</>
	);
}

/** DD-MM-YYYY → YYYY-MM-DD, or null if not a real date. */
function parseDob(text: string): string | null {
	const m = text.trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/);
	if (!m) return null;
	const [, d, mo, y] = m;
	const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	const date = new Date(`${iso}T00:00:00Z`);
	return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

function CnicStep(props: StepProps) {
	const { t, data, save } = props;
	const v = data.verification;
	const [cnic, setCnic] = useState('');
	const [name, setName] = useState(v?.fullNameOnCnic ?? '');
	const [dob, setDob] = useState(
		v?.dateOfBirth ? v.dateOfBirth.split('-').reverse().join('-') : '',
	);

	const saveDetails = async () => {
		const digits = cnic.replace(/\D/g, '');
		if (cnic && digits.length !== 13) {
			props.setError(t('shopOnboarding.cnic.numberInvalid'));
			return false;
		}
		if (!v?.cnicMasked && !cnic) {
			props.setError(t('shopOnboarding.cnic.numberInvalid'));
			return false;
		}
		if (name.trim().length < 3) {
			props.setError(t('shopOnboarding.cnic.nameInvalid'));
			return false;
		}
		const iso = parseDob(dob);
		if (!iso) {
			props.setError(t('shopOnboarding.cnic.dobInvalid'));
			return false;
		}
		return save(() =>
			api.shop.update({
				...(cnic ? { cnic: digits } : {}),
				fullNameOnCnic: name.trim(),
				dateOfBirth: iso,
			}),
		);
	};

	return (
		<PhotoStep
			{...props}
			docTypes={['CNIC_FRONT', 'CNIC_BACK']}
			body={t('shopOnboarding.cnic.body')}
			next="selfie"
			onNext={saveDetails}>
			{v?.cnicMasked ? (
				<AppText color={colors.ink.muted}>
					{t('shopOnboarding.cnic.saved', { cnic: v.cnicMasked })}
				</AppText>
			) : null}
			<TextField
				testID="cnic-number"
				label={t('shopOnboarding.cnic.number')}
				value={cnic}
				onChangeText={setCnic}
				keyboardType="number-pad"
				placeholder="35202-1234567-3"
				maxLength={15}
			/>
			<TextField
				testID="cnic-name"
				label={t('shopOnboarding.cnic.name')}
				value={name}
				onChangeText={setName}
				maxLength={80}
			/>
			<TextField
				testID="cnic-dob"
				label={t('shopOnboarding.cnic.dob')}
				value={dob}
				onChangeText={setDob}
				keyboardType="number-pad"
				placeholder="25-03-1990"
				maxLength={10}
			/>
		</PhotoStep>
	);
}

const PAYOUT_METHODS = ['JAZZCASH', 'EASYPAISA', 'BANK', 'OFFICE'] as const;

function PayoutStep({ t, data, busy, save, setError }: StepProps) {
	const current = data.verification?.payout;
	const [method, setMethod] = useState<(typeof PAYOUT_METHODS)[number]>(
		current?.method ?? 'JAZZCASH',
	);
	const [title, setTitle] = useState(
		current?.accountTitle ?? data.verification?.fullNameOnCnic ?? '',
	);
	const [number, setNumber] = useState('');
	const [bank, setBank] = useState(current?.bankName ?? '');

	const next = () => {
		if (current && !number && method === current.method)
			return void save(async () => data, 'review');
		if (title.trim().length < 3) return setError(t('shopOnboarding.cnic.nameInvalid'));
		void save(
			() =>
				api.shop.update({
					payout: {
						method,
						accountTitle: title.trim(),
						...(method === 'OFFICE' ? {} : { accountNumber: number.trim() }),
						...(method === 'BANK' ? { bankName: bank.trim() } : {}),
					},
				}),
			'review',
		);
	};

	return (
		<>
			<AppText color={colors.ink.muted}>{t('shopOnboarding.payout.body')}</AppText>
			{current ? (
				<Notice tone="success">
					{t('shopOnboarding.payout.saved', {
						method: t(`shopOnboarding.payout.methods.${current.method}`),
						last4: current.accountLast4,
					})}
				</Notice>
			) : null}
			<View style={styles.chips}>
				{PAYOUT_METHODS.map((m) => (
					<Chip
						key={m}
						label={t(`shopOnboarding.payout.methods.${m}`)}
						selected={method === m}
						onPress={() => setMethod(m)}
					/>
				))}
			</View>
			<TextField
				label={t('shopOnboarding.payout.accountTitle')}
				value={title}
				onChangeText={setTitle}
				maxLength={80}
			/>
			{method === 'JAZZCASH' || method === 'EASYPAISA' ? (
				<TextField
					testID="payout-number"
					label={t('shopOnboarding.payout.walletNumber')}
					value={number}
					onChangeText={setNumber}
					keyboardType="phone-pad"
					placeholder="0300 1234567"
					maxLength={16}
				/>
			) : null}
			{method === 'BANK' ? (
				<>
					<TextField
						label={t('shopOnboarding.payout.bankNumber')}
						value={number}
						onChangeText={setNumber}
						autoCapitalize="characters"
						maxLength={34}
					/>
					<TextField
						label={t('shopOnboarding.payout.bankName')}
						value={bank}
						onChangeText={setBank}
						maxLength={60}
					/>
				</>
			) : null}
			<Button
				testID="payout-next"
				title={t('shopOnboarding.next')}
				icon="arrow-forward"
				loading={busy}
				onPress={next}
			/>
		</>
	);
}

function missingLabel(t: T, item: string): string {
	const [kind, doc] = item.split(':');
	if (kind === 'photo' && doc)
		return t('shopOnboarding.missing.photo', { doc: t(`shopOnboarding.docs.${doc}`) });
	if (kind === 'photoProcessing' && doc)
		return t('shopOnboarding.missing.photoProcessing', { doc: t(`shopOnboarding.docs.${doc}`) });
	return t(`shopOnboarding.missing.${item}`);
}

function ReviewStep({ t, data, busy, save }: StepProps) {
	const queryClient = useQueryClient();
	const missing = data.verification?.missing ?? [];
	const onlyProcessing =
		missing.length > 0 && missing.every((m) => m.startsWith('photoProcessing'));

	const submit = async () => {
		const ok = await save(() => api.shop.submit());
		if (ok) {
			await queryClient.invalidateQueries({ queryKey: ['me'] });
			router.replace('/shop-onboarding');
		}
	};

	return (
		<>
			<Card style={styles.photoCard}>
				<AppText variant="heading">{data.shop?.name}</AppText>
				{data.shop?.shopType ? (
					<AppText color={colors.ink.muted}>
						{t(`shopOnboarding.types.${data.shop.shopType}`)}
					</AppText>
				) : null}
				{data.verification?.cnicMasked ? (
					<AppText>
						{data.verification.fullNameOnCnic} · {data.verification.cnicMasked}
					</AppText>
				) : null}
			</Card>
			{missing.length ? (
				<Notice tone={onlyProcessing ? 'info' : 'problem'}>
					{onlyProcessing
						? t('shopOnboarding.review.processing')
						: `${t('shopOnboarding.review.missing')} ${missing.map((m) => missingLabel(t, m)).join(', ')}`}
				</Notice>
			) : (
				<Notice tone="success">{t('shopOnboarding.review.ready')}</Notice>
			)}
			{onlyProcessing ? (
				<Button
					kind="secondary"
					icon="refresh"
					title={t('common.retry')}
					onPress={() => void queryClient.invalidateQueries({ queryKey: SHOP_QUERY })}
				/>
			) : null}
			<Button
				testID="submit-shop"
				title={t('shopOnboarding.review.submit')}
				icon="send"
				loading={busy}
				disabled={missing.length > 0}
				onPress={() => void submit()}
			/>
		</>
	);
}

const styles = StyleSheet.create({
	center: { justifyContent: 'center', alignItems: 'center' },
	progress: { flexDirection: 'row', gap: space[1] },
	dot: { flex: 1, height: 6, borderRadius: 3 },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	photoCard: { gap: space[3] },
});
