/**
 * "Become a rider" (task 4.1; docs/plan/10 §3.4): vehicle → details (number plate, CNIC, name,
 * birth date, emergency contact) → photos (CNIC both sides, selfie with CNIC, driving licence —
 * required for every vehicle, vehicle papers, vehicle with plate) → send. Then the status:
 * waiting / fix these items / approved / not approved (apply again later).
 * Every part saves at once, so the rider can stop and continue. Screenshots are blocked.
 */
import { type MyRiderResponse, RIDER_REQUIRED_DOCS, type VehicleClass } from '@qareebgo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePreventScreenCapture } from 'expo-screen-capture';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AccountButton } from '@/components/account-button';
import { AppText, Button, Card, Chip, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { RIDER_KEYS } from '@/rider/queries';
import { useSession } from '@/state/session';
import { colors, space } from '@/theme';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';

const VEHICLES: VehicleClass[] = ['BIKE', 'RICKSHAW', 'PICKUP'];
type T = ReturnType<typeof useLang>['t'];

function missingLabel(t: T, item: string): string {
	const [kind, doc] = item.split(':');
	if (kind === 'photo' || kind === 'photoProcessing')
		return t(`riderOnboarding.missing.${kind}`, { doc: t(`riderOnboarding.docs.${doc}`) });
	return t(`riderOnboarding.missing.${item}`);
}

export default function RiderOnboarding() {
	usePreventScreenCapture('rider-kyc');
	const { t } = useLang();
	const queryClient = useQueryClient();
	const setMode = useSession((s) => s.setMode);
	const me = useQuery({ queryKey: RIDER_KEYS.me, queryFn: () => api.rider.me() });
	const [vehicle, setVehicle] = useState<VehicleClass>('BIKE');
	const [form, setForm] = useState({
		vehicleNumber: '',
		cnic: '',
		fullNameOnCnic: '',
		dateOfBirth: '',
		emergencyContactName: '',
		emergencyContactPhone: '',
	});
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);

	const data = me.data;
	const rider = data?.rider ?? null;
	const v = data?.verification ?? null;
	const editable = v ? ['DRAFT', 'NEEDS_INFO'].includes(v.status) : false;

	// Fill the form from what is saved (the CNIC itself is never sent back — only masked).
	useEffect(() => {
		if (!rider) return;
		setForm((f) => ({
			...f,
			vehicleNumber: f.vehicleNumber || (rider.vehicleNumber ?? ''),
			fullNameOnCnic: f.fullNameOnCnic || (v?.fullNameOnCnic ?? ''),
			dateOfBirth: f.dateOfBirth || (v?.dateOfBirth ?? ''),
			emergencyContactName: f.emergencyContactName || (rider.emergencyContactName ?? ''),
			emergencyContactPhone:
				f.emergencyContactPhone || (rider.emergencyContactPhone?.replace(/^\+92/, '0') ?? ''),
		}));
		setVehicle(rider.vehicleClass);
	}, [rider, v?.fullNameOnCnic, v?.dateOfBirth]);

	const update = (next: MyRiderResponse) => {
		queryClient.setQueryData(RIDER_KEYS.me, next);
		void queryClient.invalidateQueries({ queryKey: ['me'] });
	};

	const run = async (key: string, fn: () => Promise<MyRiderResponse>) => {
		setBusy(key);
		setError(null);
		setSaved(false);
		try {
			update(await fn());
			return true;
		} catch (e) {
			const message =
				e instanceof PhotoError
					? e.code === 'CANCELLED'
						? null
						: t(`errors.${e.code}`)
					: errorMessage(t, e);
			setError(message);
			return false;
		} finally {
			setBusy(null);
		}
	};

	const start = () =>
		run('start', async () => {
			const permission = await Location.requestForegroundPermissionsAsync();
			if (!permission.granted) throw { code: 'LOCATION_PERMISSION' };
			const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
			return api.rider.apply({
				vehicleClass: vehicle,
				lat: p.coords.latitude,
				lng: p.coords.longitude,
			});
		});

	const saveDetails = async () => {
		const body = {
			vehicleClass: vehicle,
			...(form.vehicleNumber ? { vehicleNumber: form.vehicleNumber } : {}),
			...(form.cnic ? { cnic: form.cnic } : {}),
			...(form.fullNameOnCnic ? { fullNameOnCnic: form.fullNameOnCnic } : {}),
			...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : {}),
			...(form.emergencyContactName ? { emergencyContactName: form.emergencyContactName } : {}),
			...(form.emergencyContactPhone ? { emergencyContactPhone: form.emergencyContactPhone } : {}),
		};
		if (await run('details', () => api.rider.update(body))) {
			setForm((f) => ({ ...f, cnic: '' }));
			setSaved(true);
		}
	};

	const photo = (docType: (typeof RIDER_REQUIRED_DOCS)[number]) =>
		run(docType, async () => {
			const taken = await takePhoto({ front: docType === 'SELFIE_WITH_CNIC' });
			const file = await uploadPhoto(taken, 'KYC');
			return api.rider.attachDocument({
				docType,
				fileId: file.id,
				...(taken.location
					? {
							capturedLat: taken.location.lat,
							capturedLng: taken.location.lng,
							capturedAt: taken.location.at,
						}
					: {}),
			});
		});

	const set = (key: keyof typeof form) => (value: string) =>
		setForm((f) => ({ ...f, [key]: value }));

	return (
		<Screen>
			<Header title={t('riderOnboarding.title')} right={<AccountButton />} />
			{me.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{me.isError ? <Notice tone="problem">{errorMessage(t, me.error)}</Notice> : null}
			{error ? <Notice tone="problem">{error}</Notice> : null}

			{data && !rider ? (
				<Card style={styles.gap}>
					<AppText color={colors.ink.muted}>{t('riderOnboarding.intro')}</AppText>
					<AppText variant="label">{t('riderOnboarding.vehicle')}</AppText>
					<View style={styles.chips}>
						{VEHICLES.map((x) => (
							<Chip
								key={x}
								label={t(`riderOnboarding.vehicles.${x}`)}
								selected={vehicle === x}
								onPress={() => setVehicle(x)}
							/>
						))}
					</View>
					<AppText variant="small" color={colors.ink.muted}>
						{t('riderOnboarding.locationHelp')}
					</AppText>
					<Button
						icon="bicycle"
						title={t('riderOnboarding.start')}
						loading={busy === 'start'}
						onPress={() => void start()}
					/>
				</Card>
			) : null}

			{rider && v ? (
				<>
					<Card style={styles.gap}>
						<AppText variant="label">{t('riderOnboarding.statuses.' + v.status)}</AppText>
						{v.status === 'NEEDS_INFO' && v.needsInfoItems.length ? (
							<Notice tone="problem">{`${t('riderOnboarding.needsInfo')} ${v.needsInfoItems.join(', ')}`}</Notice>
						) : null}
						{v.status === 'REJECTED' ? (
							<>
								{v.decisionReason ? (
									<Notice tone="problem">
										{t('riderOnboarding.rejected', { reason: v.decisionReason })}
									</Notice>
								) : null}
								<Button
									kind="secondary"
									icon="refresh"
									title={t('riderOnboarding.reapply')}
									loading={busy === 'reapply'}
									onPress={() => void run('reapply', () => api.rider.reapply())}
								/>
							</>
						) : null}
						{rider.status === 'ACTIVE' ? (
							<>
								<Notice tone="success">{t('riderOnboarding.approvedBody')}</Notice>
								<Button
									icon="radio"
									title={t('riderOnboarding.openJobs')}
									onPress={() => void setMode('rider').then(() => router.replace('/rider/jobs'))}
								/>
							</>
						) : null}
					</Card>

					{editable ? (
						<>
							<Card style={styles.gap}>
								<AppText variant="heading">{t('riderOnboarding.details')}</AppText>
								<View style={styles.chips}>
									{VEHICLES.map((x) => (
										<Chip
											key={x}
											label={t(`riderOnboarding.vehicles.${x}`)}
											selected={vehicle === x}
											onPress={() => setVehicle(x)}
										/>
									))}
								</View>
								<TextField
									label={t('riderOnboarding.vehicleNumber')}
									value={form.vehicleNumber}
									onChangeText={set('vehicleNumber')}
									autoCapitalize="characters"
								/>
								<TextField
									label={t('riderOnboarding.cnic')}
									value={form.cnic}
									onChangeText={set('cnic')}
									keyboardType="number-pad"
									placeholder={v.cnicMasked ?? '35202-1234567-1'}
								/>
								<TextField
									label={t('riderOnboarding.nameOnCnic')}
									value={form.fullNameOnCnic}
									onChangeText={set('fullNameOnCnic')}
								/>
								<TextField
									label={t('riderOnboarding.dob')}
									value={form.dateOfBirth}
									onChangeText={set('dateOfBirth')}
									placeholder="1995-04-01"
								/>
								<TextField
									label={t('riderOnboarding.emergencyName')}
									value={form.emergencyContactName}
									onChangeText={set('emergencyContactName')}
								/>
								<TextField
									label={t('riderOnboarding.emergencyPhone')}
									value={form.emergencyContactPhone}
									onChangeText={set('emergencyContactPhone')}
									keyboardType="phone-pad"
								/>
								{saved ? <Notice tone="success">{t('riderOnboarding.saved')}</Notice> : null}
								<Button
									icon="save"
									title={t('riderOnboarding.saveDetails')}
									loading={busy === 'details'}
									onPress={() => void saveDetails()}
								/>
							</Card>

							<Card style={styles.gap}>
								<AppText variant="heading">{t('riderOnboarding.photos')}</AppText>
								{RIDER_REQUIRED_DOCS.map((doc) => {
									const have = v.documents.find((d) => d.docType === doc);
									const state = !have
										? null
										: have.fileStatus === 'READY'
											? t('riderOnboarding.done')
											: have.fileStatus === 'REJECTED'
												? null
												: t('riderOnboarding.processing');
									return (
										<View key={doc} style={styles.docRow}>
											<View style={styles.flex}>
												<AppText weight="semibold">{t(`riderOnboarding.docs.${doc}`)}</AppText>
												{state ? (
													<AppText variant="small" color={colors.status.done.fg}>
														{state}
													</AppText>
												) : null}
											</View>
											<Button
												compact
												kind={have ? 'secondary' : 'primary'}
												icon="camera"
												title={have ? t('riderOnboarding.retake') : t('riderOnboarding.take')}
												loading={busy === doc}
												disabled={busy !== null && busy !== doc}
												onPress={() => void photo(doc)}
											/>
										</View>
									);
								})}
							</Card>

							{v.missing.length ? (
								<Notice tone="info">
									{`${t('riderOnboarding.missingTitle')} ${v.missing.map((m) => missingLabel(t, m)).join('، ')}`}
								</Notice>
							) : null}
							<Button
								icon="send"
								title={t('riderOnboarding.submit')}
								disabled={v.missing.length > 0}
								loading={busy === 'submit'}
								onPress={() => void run('submit', () => api.rider.submit())}
							/>
						</>
					) : null}
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	docRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
