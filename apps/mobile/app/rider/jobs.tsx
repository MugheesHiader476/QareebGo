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
import { Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Header,
	HeaderBand,
	ListGroup,
	ListRow,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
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
import { colors, space } from '@/theme';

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
	const overLimit = Boolean(
		rider && rider.cashLimitPaisa > 0 && rider.cashInHandPaisa >= rider.cashLimitPaisa,
	);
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
		<Screen
			header={
				rider && active ? (
					<HeaderBand testID="rider-status-band">
						{/* One status + one action. "Online" only shows once the server has confirmed it. */}
						<View style={styles.row}>
							<AppText variant="title" color={colors.ink.inverse} style={styles.flex}>
								{t('tabs.jobs')}
							</AppText>
							<View style={[styles.statePill, online ? styles.stateOn : styles.stateOff]}>
								<View
									style={[
										styles.stateDot,
										{ backgroundColor: online ? colors.status.done.fg : colors.ink.muted },
									]}
								/>
								<AppText
									variant="small"
									weight="bold"
									color={online ? colors.status.done.fg : colors.ink.DEFAULT}>
									{online ? t('rider.online') : t('rider.offline')}
								</AppText>
							</View>
						</View>
						<AppText color={colors.deep.muted}>
							{online ? t('rider.onlineHelp') : t('rider.offlineHelp')}
						</AppText>
						{toggle.isError ? (
							<Notice tone="problem">{errorMessage(t, toggle.error)}</Notice>
						) : null}
						{toggle.isError &&
						(toggle.error as { code?: string } | null)?.code === 'LOCATION_PERMISSION' ? (
							<Button
								kind="inverse"
								icon="settings-outline"
								title={t('permissions.openSettings')}
								onPress={() => void Linking.openSettings()}
							/>
						) : null}
						{rider.availability !== 'ON_JOB' ? (
							<Button
								testID="online-toggle"
								kind={online ? 'inverse' : 'accent'}
								icon={online ? 'pause' : 'power'}
								title={online ? t('rider.goOffline') : t('rider.goOnline')}
								loading={toggle.isPending}
								onPress={() => (online ? toggle.mutate(false) : void goOnline())}
							/>
						) : (
							<Button
								kind="accent"
								icon="navigate"
								title={t('tabs.active')}
								onPress={() => router.push('/rider/active')}
							/>
						)}
					</HeaderBand>
				) : undefined
			}>
			{rider && active ? null : <Header title={t('tabs.jobs')} />}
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
					{overLimit ? <Notice tone="problem">{t('errors.CASH_LIMIT_EXCEEDED')}</Notice> : null}

					<ListGroup>
						<ListRow
							icon="cash-outline"
							iconColor={overLimit ? colors.status.problem.fg : colors.ink.muted}
							title={t('rider.cashHeld')}
							subtitle={t('rider.limitTile', { limit: formatPKR(rider.cashLimitPaisa) })}
							value={formatPKR(rider.cashInHandPaisa)}
							strongValue
						/>
						<ListRow
							icon="ribbon-outline"
							iconColor={colors.ink.muted}
							title={t('rider.levelTile')}
							{...(rider.recentStrikes > 0
								? { subtitle: t('rider.strikes', { count: rider.recentStrikes }) }
								: {})}
							value={t(`rider.tiers.${rider.trustTier}`)}
							strongValue
							last
						/>
					</ListGroup>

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

/** Online = the deep anchor panel; offline = a plain white group (same layout, same action place). */
const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	statePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: space[3],
		paddingVertical: 6,
		borderRadius: 99,
	},
	stateOn: { backgroundColor: colors.status.done.bg },
	stateOff: { backgroundColor: colors.surface.soft },
	stateDot: { width: 8, height: 8, borderRadius: 4 },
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
