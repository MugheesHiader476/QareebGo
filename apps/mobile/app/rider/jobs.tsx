/**
 * Rider "Jobs" tab (docs/plan/10 §3.4): online switch, cash in hand and level, open offers
 * (the full-screen alarm also shows them), the current job, or the application status for
 * riders who are not approved yet.
 */
import { formatPKR } from '@qareebgo/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
	StatTile,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import {
	ensureLocationPermission,
	sendCurrentPosition,
	startJobTracking,
	stopTracking,
} from '@/rider/location';
import { km, useDismissedOffers } from '@/rider/offer-alarm';
import { RIDER_KEYS } from '@/rider/queries';
import { useRider } from '@/rider/use-rider';
import { colors, radius, space } from '@/theme';

const DISCLOSURE_KEY = 'qg.rider.locationDisclosure';

export default function JobsScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const me = useRider();
	const rider = me.data?.rider ?? null;
	const active = rider?.status === 'ACTIVE';
	const online = rider?.availability === 'ONLINE' || rider?.availability === 'ON_JOB';
	const offers = useQuery({
		queryKey: RIDER_KEYS.offers,
		queryFn: () => api.rider.offers(),
		enabled: active && online,
		refetchInterval: 15_000,
	});
	const dismiss = useDismissedOffers((s) => s.dismiss);
	// Google Play "prominent disclosure": explain location sharing before the first time online.
	const [disclosure, setDisclosure] = useState(false);
	const goOnline = async () => {
		const seen = await AsyncStorage.getItem(DISCLOSURE_KEY).catch(() => null);
		if (seen === '1') toggle.mutate(true);
		else setDisclosure(true);
	};

	const toggle = useMutation({
		mutationFn: async (next: boolean) => {
			if (next) {
				if (!(await ensureLocationPermission())) throw { code: 'LOCATION_PERMISSION' };
				await api.rider.setOnline(true);
				await sendCurrentPosition().catch(() => undefined);
			} else {
				await api.rider.setOnline(false);
				await stopTracking();
			}
		},
		onSettled: () => void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.me }),
	});
	const accept = useMutation({
		mutationFn: (id: string) => api.deliveries.accept(id, `accept-${id}-${randomUUID()}`),
		onSuccess: (job) => {
			dismiss(job.deliveryId);
			queryClient.setQueryData(RIDER_KEYS.active, { job });
			// Like inDrive: location sharing switches to job mode the moment the job is accepted.
			void startJobTracking().catch(() => undefined);
			void queryClient.invalidateQueries({ queryKey: RIDER_KEYS.me });
			router.push('/rider/active');
		},
		onError: () => void offers.refetch(),
	});
	const decline = useMutation({
		mutationFn: (id: string) => api.deliveries.decline(id),
		onSettled: (_d, _e, id) => {
			dismiss(id);
			void offers.refetch();
		},
	});

	return (
		<Screen>
			<Header title={t('tabs.jobs')} />
			{me.isPending ? <Skeleton rows={2} height={120} /> : null}
			{me.isError ? <Notice tone="problem">{errorMessage(t, me.error)}</Notice> : null}

			{me.data && !rider ? (
				<Card style={styles.gap}>
					<AppText variant="heading">{t('rider.notRider')}</AppText>
					<AppText color={colors.ink.muted}>{t('rider.notRiderBody')}</AppText>
					<Button
						icon="bicycle"
						title={t('rider.apply')}
						onPress={() => router.push('/rider-onboarding')}
					/>
				</Card>
			) : null}

			{rider?.status === 'PENDING_VERIFICATION' ? (
				<Card style={styles.gap}>
					<AppText variant="heading">{t('rider.pending')}</AppText>
					<AppText color={colors.ink.muted}>{t('rider.pendingBody')}</AppText>
					<Button
						kind="secondary"
						icon="document-text"
						title={t('rider.continueApplication')}
						onPress={() => router.push('/rider-onboarding')}
					/>
				</Card>
			) : null}

			{rider && (rider.status === 'SUSPENDED' || rider.status === 'BANNED') ? (
				<Notice tone="problem">{`${t('rider.suspended')} ${t('rider.suspendedBody')}`}</Notice>
			) : null}

			{rider && active ? (
				<>
					<View style={[styles.status, online ? styles.statusOn : styles.statusOff]}>
						<View style={styles.row}>
							<View style={[styles.pulse, online ? styles.pulseOn : styles.pulseOff]}>
								<Ionicons
									name={online ? 'radio' : 'moon-outline'}
									size={22}
									color={online ? colors.ink.inverse : colors.ink.muted}
								/>
							</View>
							<View style={styles.flex}>
								<AppText variant="heading" color={online ? colors.ink.inverse : colors.ink.strong}>
									{online ? t('rider.online') : t('rider.offline')}
								</AppText>
								<AppText
									variant="small"
									color={online ? 'rgba(255,255,255,0.85)' : colors.ink.muted}>
									{online ? t('rider.onlineHelp') : t('rider.offlineHelp')}
								</AppText>
							</View>
						</View>
						{toggle.isError ? (
							<Notice tone="problem">{errorMessage(t, toggle.error)}</Notice>
						) : null}
						{rider.availability !== 'ON_JOB' ? (
							<Button
								testID="online-toggle"
								kind={online ? 'secondary' : 'primary'}
								icon={online ? 'pause' : 'power'}
								title={online ? t('rider.goOffline') : t('rider.goOnline')}
								loading={toggle.isPending}
								onPress={() => (online ? toggle.mutate(false) : void goOnline())}
							/>
						) : (
							<Button
								kind="secondary"
								icon="navigate"
								title={t('tabs.active')}
								onPress={() => router.push('/rider/active')}
							/>
						)}
					</View>

					<View style={styles.tiles}>
						<StatTile
							icon="cash-outline"
							label={t('rider.cashTile')}
							value={formatPKR(rider.cashInHandPaisa)}
							hint={t('rider.limitTile', { limit: formatPKR(rider.cashLimitPaisa) })}
						/>
						<StatTile
							icon="ribbon-outline"
							label={t('rider.levelTile')}
							value={t(`rider.tiers.${rider.trustTier}`)}
							{...(rider.recentStrikes > 0
								? {
										hint: t('rider.strikes', { count: rider.recentStrikes }),
										tone: 'problem' as const,
									}
								: {})}
						/>
					</View>

					{online && rider.availability === 'ONLINE' ? (
						<>
							<SectionHeader title={t('rider.offers')} />
							{accept.isError ? (
								<Notice tone="problem">{errorMessage(t, accept.error)}</Notice>
							) : null}
							{offers.data?.items.length === 0 ? (
								<EmptyState icon="hourglass-outline" title={t('rider.noOffers')} />
							) : null}
							{offers.data?.items.map((o) => (
								<Card key={o.deliveryId} style={styles.offer}>
									<View style={styles.row}>
										<AppText variant="title" color={colors.ink.strong} style={styles.flex}>
											{formatPKR(o.riderFeePaisa)}
										</AppText>
										<View style={styles.kmPill}>
											<AppText variant="small" weight="bold" color={colors.ink.strong}>
												{km(o.pickup.distanceM + o.drop.distanceM)}
											</AppText>
										</View>
									</View>
									<View style={styles.route}>
										<View style={styles.routeRail}>
											<View style={[styles.routeDot, styles.routeFrom]} />
											<View style={styles.routeLine} />
											<View style={[styles.routeDot, styles.routeTo]} />
										</View>
										<View style={styles.routeText}>
											<View>
												<AppText weight="semibold" color={colors.ink.strong}>
													{o.pickup.name}
												</AppText>
												<AppText variant="small" color={colors.ink.muted}>
													{t('rider.pickupIn', { distance: km(o.pickup.distanceM) })}
												</AppText>
											</View>
											<View>
												<AppText weight="semibold" color={colors.ink.strong}>
													{t('rider.dropLabel')}
												</AppText>
												<AppText variant="small" color={colors.ink.muted}>
													{t('rider.dropIn', { distance: km(o.drop.distanceM) })}
												</AppText>
											</View>
										</View>
									</View>
									{o.cashToCollectPaisa > 0 ? (
										<AppText color={colors.status.progress.fg}>
											{t('rider.offerCash', { amount: formatPKR(o.cashToCollectPaisa) })}
										</AppText>
									) : null}
									<View style={styles.row}>
										<View style={styles.flex}>
											<Button
												compact
												icon="checkmark-circle"
												title={t('rider.accept')}
												loading={accept.isPending && accept.variables === o.deliveryId}
												disabled={accept.isPending}
												onPress={() => accept.mutate(o.deliveryId)}
											/>
										</View>
										<View style={styles.flex}>
											<Button
												compact
												kind="secondary"
												title={t('rider.ignore')}
												disabled={decline.isPending}
												onPress={() => decline.mutate(o.deliveryId)}
											/>
										</View>
									</View>
								</Card>
							))}
						</>
					) : null}
				</>
			) : null}
			<BottomSheet
				visible={disclosure}
				onClose={() => setDisclosure(false)}
				title={t('rider.disclosureTitle')}>
				<AppText>{t('rider.disclosureBody')}</AppText>
				<Button
					testID="disclosure-accept"
					icon="location"
					title={t('rider.disclosureAccept')}
					onPress={() => {
						setDisclosure(false);
						void AsyncStorage.setItem(DISCLOSURE_KEY, '1').catch(() => undefined);
						toggle.mutate(true);
					}}
				/>
				<Button kind="secondary" title={t('common.cancel')} onPress={() => setDisclosure(false)} />
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	status: { gap: space[4], padding: space[4], borderRadius: 22 },
	statusOn: { backgroundColor: colors.brand[700] },
	statusOff: {
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.line,
	},
	pulse: {
		width: 48,
		height: 48,
		borderRadius: radius.full,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pulseOn: { backgroundColor: 'rgba(255,255,255,0.18)' },
	pulseOff: { backgroundColor: colors.surface.soft },
	tiles: { flexDirection: 'row', gap: space[3] },
	offer: { gap: space[3] },
	kmPill: {
		paddingHorizontal: space[3],
		paddingVertical: 4,
		borderRadius: 99,
		backgroundColor: colors.surface.soft,
	},
	route: { flexDirection: 'row', gap: space[3] },
	routeRail: { width: 14, alignItems: 'center', paddingVertical: 6 },
	routeDot: { width: 12, height: 12, borderRadius: 6 },
	routeFrom: { backgroundColor: colors.ink.strong },
	routeTo: { backgroundColor: colors.brand[600] },
	routeLine: { flex: 1, width: 2, backgroundColor: colors.surface.lineStrong, marginVertical: 2 },
	routeText: { flex: 1, gap: space[3] },
});
