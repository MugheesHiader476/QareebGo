/**
 * Rider "Active job" (docs/plan/10 §3.4, 08 §6): one clear step at a time —
 *   go to shop → pickup (shop's code + parcel photo) → go to buyer → deliver (buyer's code +
 *   photo + cash if asked) — or "could not deliver" → return to the shop (return code).
 * Directions open the phone's map app; calls are logged (2 buyer calls before "not reachable").
 * Screenshots are blocked here: buyer phone numbers and codes are on screen.
 */
import {
	DELIVERY_FAIL_REASONS,
	DROP_JOB_REASONS,
	formatPKR,
	haversineMeters,
	type RiderJobView,
} from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePreventScreenCapture } from 'expo-screen-capture';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { openDirections } from '@/components/directions';
import { LiveMap } from '@/components/map';
import { EmptyState } from '@/components/market';
import {
	AppText,
	Avatar,
	BottomSheet,
	Button,
	Card,
	Chip,
	Header,
	Notice,
	Screen,
	Skeleton,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { startTracking } from '@/rider/location';
import { RIDER_KEYS } from '@/rider/queries';
import { useMyPosition } from '@/rider/use-my-position';
import { useRoute } from '@/rider/use-route';
import { colors, radius, space } from '@/theme';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';

type Sheet = 'pickup' | 'deliver' | 'fail' | 'returned' | 'drop' | null;
type Fail = (typeof DELIVERY_FAIL_REASONS)[number];
type Drop = (typeof DROP_JOB_REASONS)[number];

async function here() {
	const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
	return { lat: p.coords.latitude, lng: p.coords.longitude };
}

export default function ActiveJobScreen() {
	usePreventScreenCapture('rider-job');
	const { t } = useLang();
	const queryClient = useQueryClient();
	const [sheet, setSheet] = useState<Sheet>(null);
	const [code, setCode] = useState('');
	const [photo, setPhoto] = useState<string | null>(null);
	const [photoBusy, setPhotoBusy] = useState(false);
	const [photoError, setPhotoError] = useState<string | null>(null);
	const [cashOk, setCashOk] = useState(false);
	const active = useQuery({
		queryKey: RIDER_KEYS.active,
		queryFn: () => api.rider.activeJob(),
		refetchInterval: 20_000,
	});
	const job = active.data?.job ?? null;

	const done = (next: RiderJobView | null) => {
		queryClient.setQueryData(RIDER_KEYS.active, {
			job: next && next.actions.length ? next : null,
		});
		void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.me });
		void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.earnings });
		setSheet(null);
		setCode('');
		setPhoto(null);
		setCashOk(false);
	};

	const step = useMutation({
		mutationFn: async (
			a:
				| { kind: 'arrived_pickup' | 'arrived_drop' }
				| { kind: 'pickup' | 'deliver' | 'returned' }
				| { kind: 'fail'; reason: Fail }
				| { kind: 'drop'; reason: Drop },
		): Promise<RiderJobView | null> => {
			if (!job) return null;
			const id = job.deliveryId;
			const at = a.kind === 'drop' ? null : await here();
			switch (a.kind) {
				case 'arrived_pickup':
					return api.deliveries.arrivedPickup(id, at!);
				case 'arrived_drop':
					return api.deliveries.arrivedDrop(id, at!);
				case 'pickup':
					return api.deliveries.pickup(id, { code, photoFileId: photo!, ...at! });
				case 'deliver':
					return api.deliveries.deliver(id, {
						code,
						photoFileId: photo!,
						cashCollectedPaisa: job.cashToCollectPaisa,
						...at!,
					});
				case 'returned':
					return api.deliveries.returned(id, { code, ...at! });
				case 'fail':
					return api.deliveries.fail(id, {
						reasonCode: a.reason,
						...(photo ? { photoFileId: photo } : {}),
						...at!,
					});
				case 'drop':
					await api.deliveries.drop(id, a.reason);
					return null;
			}
		},
		onSuccess: (next) => done(next),
		onError: (e: { code?: string }) => {
			if (e.code === 'DELIVERY_CHANGED' || e.code === 'JOB_NOT_FOUND') void active.refetch();
		},
	});

	const call = async (callee: 'BUYER' | 'SHOP', phone: string | null) => {
		if (!job || !phone) return;
		void api.deliveries
			.callLog(job.deliveryId, callee)
			.then(() => active.refetch())
			.catch(() => undefined);
		await Linking.openURL(`tel:${phone}`);
	};

	const snap = async () => {
		setPhotoError(null);
		setPhotoBusy(true);
		try {
			const taken = await takePhoto({ withLocation: true });
			const file = await uploadPhoto(taken, 'PROOF');
			setPhoto(file.id);
		} catch (e) {
			if (!(e instanceof PhotoError && e.code === 'CANCELLED'))
				setPhotoError(e instanceof PhotoError ? t(`errors.${e.code}`) : errorMessage(t, e));
		} finally {
			setPhotoBusy(false);
		}
	};

	const open = (next: Exclude<Sheet, null>) => {
		step.reset();
		setCode('');
		setPhoto(null);
		setCashOk(false);
		setPhotoError(null);
		setSheet(next);
	};
	const can = (a: RiderJobView['actions'][number]) => job?.actions.includes(a) ?? false;
	const toShop = job && ['ASSIGNED', 'AT_PICKUP', 'RETURNING'].includes(job.status);
	// On a job the map follows the rider live (like inDrive); fast location sharing is already on
	// from the moment of accepting — this also restarts it if the app was closed meanwhile.
	const me = useMyPosition(Boolean(job));
	const jobId = job?.deliveryId;
	useEffect(() => {
		if (jobId) void startTracking('job').catch(() => undefined);
	}, [jobId]);
	const next = job ? (toShop ? job.shop : job.buyer) : null;
	const nextLat = next?.lat;
	const nextLng = next?.lng;
	const nextPoint = useMemo(
		() => (nextLat !== undefined && nextLng !== undefined ? { lat: nextLat, lng: nextLng } : null),
		[nextLat, nextLng],
	);
	// Road route when a routing service is set (D-086); else straight-line distance.
	const road = useRoute(me, nextPoint);
	const metres = road ? road.distanceM : me && next ? haversineMeters(me, next) : null;
	// Without a route: town riding ≈ 20 km/h (≈ 333 m a minute); always at least 1 minute.
	const minutes =
		metres === null ? null : Math.max(1, Math.round(road ? road.durationS / 60 : metres / 333));
	const busy = step.isPending;

	return (
		<Screen>
			<Header title={job ? t('rider.jobStatus', { orderNo: job.orderNo }) : t('tabs.active')} />
			{active.isPending ? <Skeleton rows={3} height={110} /> : null}
			{active.isError ? <Notice tone="problem">{errorMessage(t, active.error)}</Notice> : null}
			{step.isError && sheet === null ? (
				<Notice tone="problem">{errorMessage(t, step.error)}</Notice>
			) : null}

			{active.data && !job ? (
				<EmptyState
					icon="navigate-outline"
					title={t('rider.noActive')}
					body={t('rider.noActiveBody')}
					action={{ label: t('tabs.jobs'), onPress: () => router.replace('/rider/jobs') }}
				/>
			) : null}

			{job ? (
				<>
					<View style={styles.stepBanner}>
						<AppText variant="small" weight="semibold" color={colors.deep.muted}>
							{toShop ? t('rider.leg1') : t('rider.leg2')}
						</AppText>
						<AppText variant="section" color={colors.ink.inverse}>
							{t(`rider.steps.${job.status}`, { defaultValue: t(`deliveryStatus.${job.status}`) })}
						</AppText>
						<View style={styles.legs}>
							<View style={[styles.leg, styles.legOn]} />
							<View style={[styles.leg, !toShop && styles.legOn]} />
						</View>
					</View>

					<View style={[styles.mapCard]}>
						<LiveMap
							shop={{ lat: job.shop.lat, lng: job.shop.lng }}
							drop={{ lat: job.buyer.lat, lng: job.buyer.lng }}
							rider={me}
							focus={toShop ? 'shop' : 'drop'}
							follow
							route={road?.points ?? null}
							height={300}
						/>
						<View style={styles.eta}>
							<View style={styles.flex}>
								<AppText variant="small" color={colors.ink.muted}>
									{toShop ? t('rider.toShop') : t('rider.toBuyer')}
								</AppText>
								<AppText variant="heading" color={colors.ink.strong}>
									{metres === null
										? t('rider.findingYou')
										: t('rider.eta', {
												distance:
													metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`,
												minutes,
											})}
								</AppText>
							</View>
							<Button
								compact
								icon="navigate"
								title={t('rider.navigate')}
								onPress={() =>
									openDirections(
										toShop ? job.shop : job.buyer,
										toShop ? job.shop.name : job.buyer.firstName,
									)
								}
							/>
						</View>
					</View>

					{toShop ? (
						<Card style={styles.gap}>
							<View style={styles.row}>
								<Avatar name={job.shop.name} size={48} />
								<View style={styles.flex}>
									<AppText variant="small" color={colors.ink.muted}>
										{t('map.shop')}
									</AppText>
									<AppText variant="heading" color={colors.ink.strong}>
										{job.shop.name}
									</AppText>
									{job.shop.landmarkText ? (
										<AppText variant="small" color={colors.ink.muted}>
											{job.shop.landmarkText}
										</AppText>
									) : null}
								</View>
							</View>
							<View style={styles.actions}>
								<View style={styles.flex}>
									<Button
										icon="navigate"
										title={t('rider.navigate')}
										onPress={() => openDirections(job.shop, job.shop.name)}
									/>
								</View>
								{job.shop.phone ? (
									<View style={styles.flex}>
										<Button
											kind="secondary"
											icon="call"
											title={t('rider.callShop')}
											onPress={() => void call('SHOP', job.shop.phone)}
										/>
									</View>
								) : null}
							</View>
						</Card>
					) : (
						<Card style={styles.gap}>
							<View style={styles.row}>
								<Avatar name={job.buyer.firstName} size={48} color={colors.ink.subtle} />
								<View style={styles.flex}>
									<AppText variant="small" color={colors.ink.muted}>
										{t('map.you')}
									</AppText>
									<AppText variant="heading" color={colors.ink.strong}>
										{job.buyer.firstName}
									</AppText>
									<AppText variant="small" color={colors.ink.muted}>
										{job.buyer.addressText}
									</AppText>
								</View>
							</View>
							<View style={styles.actions}>
								<View style={styles.flex}>
									<Button
										icon="navigate"
										title={t('rider.navigate')}
										onPress={() => openDirections(job.buyer, job.buyer.firstName)}
									/>
								</View>
								{job.buyer.phone ? (
									<View style={styles.flex}>
										<Button
											kind="secondary"
											icon="call"
											title={t('rider.callBuyer')}
											onPress={() => void call('BUYER', job.buyer.phone)}
										/>
									</View>
								) : null}
							</View>
							{job.status === 'AT_DROP' ? (
								<AppText variant="small" color={colors.ink.muted}>
									{t('rider.callsMade', { count: job.buyerCallCount })}
								</AppText>
							) : null}
						</Card>
					)}

					<Card style={styles.gap}>
						<View style={styles.row}>
							<AppText variant="heading" color={colors.ink.strong} style={styles.flex}>
								{t('rider.items')}
							</AppText>
							<AppText variant="heading" color={colors.brand[700]}>
								{formatPKR(job.riderFeePaisa)}
							</AppText>
						</View>
						{job.items.map((i, n) => (
							<AppText key={`${i.name}-${n}`} color={colors.ink.DEFAULT}>
								{`${i.quantity} × ${i.name}`}
							</AppText>
						))}
						<AppText color={colors.ink.muted}>
							{[
								t(`vehicle.${job.vehicleClass}`),
								t('rider.packages', { count: job.packagesCount }),
								job.isFragile ? t('rider.fragile') : null,
								t('rider.parcelValue', { amount: formatPKR(job.declaredValuePaisa) }),
							]
								.filter(Boolean)
								.join(' · ')}
						</AppText>

						{job.cashToCollectPaisa > 0 ? (
							<Notice tone="info">
								{t('rider.offerCash', { amount: formatPKR(job.cashToCollectPaisa) })}
							</Notice>
						) : null}
					</Card>

					{can('arrived_pickup') ? (
						<Button
							icon="flag"
							title={t('rider.arrived')}
							loading={busy}
							onPress={() => step.mutate({ kind: 'arrived_pickup' })}
						/>
					) : null}
					{can('pickup') ? (
						<Button
							testID="pickup"
							icon="cube"
							title={t('rider.pickupTitle')}
							disabled={busy}
							onPress={() => open('pickup')}
						/>
					) : null}
					{can('arrived_drop') ? (
						<Button
							icon="flag"
							title={t('rider.arrived')}
							loading={busy}
							onPress={() => step.mutate({ kind: 'arrived_drop' })}
						/>
					) : null}
					{can('deliver') ? (
						<Button
							testID="deliver"
							icon="checkmark-done-circle"
							title={t('rider.deliverTitle')}
							disabled={busy}
							onPress={() => open('deliver')}
						/>
					) : null}
					{can('returned') ? (
						<Button
							icon="return-down-back"
							title={t('rider.returnTitle')}
							disabled={busy}
							onPress={() => open('returned')}
						/>
					) : null}
					{can('fail') ? (
						<Button
							kind="secondary"
							icon="alert-circle"
							title={t('rider.problem')}
							disabled={busy}
							onPress={() => open('fail')}
						/>
					) : null}
					{can('drop') ? (
						<Button
							kind="danger"
							icon="close-circle"
							title={t('rider.dropJob')}
							disabled={busy}
							onPress={() => open('drop')}
						/>
					) : null}
				</>
			) : null}

			{/* Pickup: shop's code + parcel photo */}
			<BottomSheet
				visible={sheet === 'pickup'}
				onClose={() => setSheet(null)}
				title={t('rider.pickupTitle')}>
				<AppText color={colors.ink.muted}>{t('rider.pickupHelp')}</AppText>
				<CodeInput label={t('rider.pickupCode')} value={code} onChange={setCode} />
				<PhotoButton
					t={t}
					done={Boolean(photo)}
					busy={photoBusy}
					error={photoError}
					onPress={() => void snap()}
				/>
				{step.isError ? <Notice tone="problem">{errorMessage(t, step.error)}</Notice> : null}
				<Button
					icon="checkmark-circle"
					title={t('rider.pickedUp')}
					disabled={code.length !== 4 || !photo}
					loading={busy}
					onPress={() => step.mutate({ kind: 'pickup' })}
				/>
			</BottomSheet>

			{/* Deliver: buyer's code + photo + cash */}
			<BottomSheet
				visible={sheet === 'deliver'}
				onClose={() => setSheet(null)}
				title={t('rider.deliverTitle')}>
				<AppText color={colors.ink.muted}>{t('rider.deliverHelp')}</AppText>
				<CodeInput label={t('rider.buyerCode')} value={code} onChange={setCode} />
				<PhotoButton
					t={t}
					done={Boolean(photo)}
					busy={photoBusy}
					error={photoError}
					onPress={() => void snap()}
				/>
				{job && job.cashToCollectPaisa > 0 ? (
					<Chip
						icon={cashOk ? 'checkbox' : 'square-outline'}
						selected={cashOk}
						label={t('rider.cashConfirm', { amount: formatPKR(job.cashToCollectPaisa) })}
						onPress={() => setCashOk(!cashOk)}
					/>
				) : null}
				{step.isError ? <Notice tone="problem">{errorMessage(t, step.error)}</Notice> : null}
				<Button
					icon="checkmark-done-circle"
					title={t('rider.delivered')}
					disabled={
						code.length !== 4 || !photo || (job !== null && job.cashToCollectPaisa > 0 && !cashOk)
					}
					loading={busy}
					onPress={() => step.mutate({ kind: 'deliver' })}
				/>
			</BottomSheet>

			{/* Return: shop's return code */}
			<BottomSheet
				visible={sheet === 'returned'}
				onClose={() => setSheet(null)}
				title={t('rider.returnTitle')}>
				<AppText color={colors.ink.muted}>{t('rider.returnHelp')}</AppText>
				<CodeInput label={t('rider.returnCode')} value={code} onChange={setCode} />
				{step.isError ? <Notice tone="problem">{errorMessage(t, step.error)}</Notice> : null}
				<Button
					icon="return-down-back"
					title={t('rider.returned')}
					disabled={code.length !== 4}
					loading={busy}
					onPress={() => step.mutate({ kind: 'returned' })}
				/>
			</BottomSheet>

			{/* Could not deliver */}
			<BottomSheet
				visible={sheet === 'fail'}
				onClose={() => setSheet(null)}
				title={t('rider.failTitle')}>
				<AppText variant="small" color={colors.ink.muted}>
					{t('rider.waitHint')}
				</AppText>
				{step.isError ? <Notice tone="problem">{errorMessage(t, step.error)}</Notice> : null}
				{DELIVERY_FAIL_REASONS.map((r) => (
					<Button
						key={r}
						kind="secondary"
						title={t(`rider.failReasons.${r}`)}
						disabled={busy}
						onPress={() => step.mutate({ kind: 'fail', reason: r })}
					/>
				))}
			</BottomSheet>

			{/* Give the job back (strike) */}
			<BottomSheet
				visible={sheet === 'drop'}
				onClose={() => setSheet(null)}
				title={t('rider.dropTitle')}>
				<Notice tone="problem">{t('rider.dropWarning')}</Notice>
				{step.isError ? <Notice tone="problem">{errorMessage(t, step.error)}</Notice> : null}
				{DROP_JOB_REASONS.map((r) => (
					<Button
						key={r}
						kind="secondary"
						title={t(`rider.dropReasons.${r}`)}
						disabled={busy}
						onPress={() => step.mutate({ kind: 'drop', reason: r })}
					/>
				))}
			</BottomSheet>
		</Screen>
	);
}

function CodeInput({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
}) {
	return (
		<TextField
			label={label}
			value={value}
			onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 4))}
			keyboardType="number-pad"
			maxLength={4}
		/>
	);
}

function PhotoButton({
	t,
	done,
	busy,
	error,
	onPress,
}: {
	t: ReturnType<typeof useLang>['t'];
	done: boolean;
	busy: boolean;
	error: string | null;
	onPress: () => void;
}) {
	return (
		<>
			<Button
				kind={done ? 'secondary' : 'primary'}
				icon={done ? 'checkmark-circle' : 'camera'}
				title={done ? t('rider.photoTaken') : t('rider.takePhoto')}
				loading={busy}
				onPress={onPress}
			/>
			{error ? <Notice tone="problem">{error}</Notice> : null}
		</>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space[2] },
	flex: { flex: 1 },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	actions: { flexDirection: 'row', gap: space[3] },
	mapCard: {
		borderRadius: radius.card,
		overflow: 'hidden',
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	eta: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4] },
	stepBanner: {
		gap: space[1],
		backgroundColor: colors.deep.DEFAULT,
		borderRadius: radius.card,
		padding: space[4],
	},
	legs: { flexDirection: 'row', gap: 4, marginTop: space[2] },
	leg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
	legOn: { backgroundColor: colors.surface.DEFAULT },
});
