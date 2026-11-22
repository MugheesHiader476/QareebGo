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
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ModeBadge } from '@/components/mode';
import { AppText, BottomSheet, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ensureLocationPermission, sendCurrentPosition, stopTracking } from '@/rider/location';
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
			<ModeBadge mode="rider" />
			<Header title={t('tabs.jobs')} />
			{me.isPending ? <ActivityIndicator color={colors.mode.rider} /> : null}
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
					<Card style={[styles.gap, online ? styles.onlineCard : null]}>
						<View style={styles.row}>
							<View
								style={[
									styles.dot,
									{ backgroundColor: online ? colors.status.done.fg : colors.ink.subtle },
								]}
							/>
							<AppText variant="heading" style={styles.flex}>
								{online ? t('rider.online') : t('rider.offline')}
							</AppText>
						</View>
						{online ? <AppText color={colors.ink.muted}>{t('rider.onlineHelp')}</AppText> : null}
						{toggle.isError ? (
							<Notice tone="problem">{errorMessage(t, toggle.error)}</Notice>
						) : null}
						{rider.availability !== 'ON_JOB' ? (
							<Button
								testID="online-toggle"
								kind={online ? 'secondary' : 'primary'}
								icon={online ? 'pause-circle' : 'radio'}
								title={online ? t('rider.goOffline') : t('rider.goOnline')}
								loading={toggle.isPending}
								onPress={() => (online ? toggle.mutate(false) : void goOnline())}
							/>
						) : (
							<Button
								icon="navigate"
								title={t('tabs.active')}
								onPress={() => router.push('/rider/active')}
							/>
						)}
					</Card>

					<Card style={styles.gap}>
						<AppText>
							{t('rider.cashInHand', {
								amount: formatPKR(rider.cashInHandPaisa),
								limit: formatPKR(rider.cashLimitPaisa),
							})}
						</AppText>
						<AppText color={colors.ink.muted}>
							{t('rider.tier', { tier: t(`rider.tiers.${rider.trustTier}`) })}
						</AppText>
						{rider.recentStrikes > 0 ? (
							<AppText color={colors.status.problem.fg}>
								{t('rider.strikes', { count: rider.recentStrikes })}
							</AppText>
						) : null}
					</Card>

					{online && rider.availability === 'ONLINE' ? (
						<>
							<AppText variant="heading">{t('rider.offers')}</AppText>
							{accept.isError ? (
								<Notice tone="problem">{errorMessage(t, accept.error)}</Notice>
							) : null}
							{offers.data?.items.length === 0 ? (
								<AppText color={colors.ink.muted}>{t('rider.noOffers')}</AppText>
							) : null}
							{offers.data?.items.map((o) => (
								<Card key={o.deliveryId} style={styles.gap}>
									<AppText variant="heading" color={colors.mode.rider}>
										{t('rider.offerFee', { fee: formatPKR(o.riderFeePaisa) })}
									</AppText>
									<AppText weight="semibold">
										{t('rider.offerFrom', { shop: o.pickup.name })}
									</AppText>
									<AppText color={colors.ink.muted}>
										{t('rider.offerDistance', {
											pickup: km(o.pickup.distanceM),
											drop: km(o.drop.distanceM),
										})}
									</AppText>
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
	dot: { width: 14, height: 14, borderRadius: radius.full },
	onlineCard: { borderWidth: 2, borderColor: colors.status.done.fg },
});
