/**
 * Full-screen job offer for riders (docs/plan/10 §3.4): rings and vibrates, shows the fee,
 * distances, parcel and any cash to collect, with a countdown. First accept wins on the server;
 * "Not this one" is free. Offers arrive by live socket hint, by push (jobs channel) and by a
 * 15-second poll while online — the list always comes from GET /rider/offers.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Modal, StyleSheet, Vibration, View } from 'react-native';
import { create } from 'zustand';
import { api } from '@/api';
import { AppText, Button, Notice } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, radius, space } from '@/theme';
import ringSound from '../../assets/ring.wav';
import { startJobTracking } from './location';
import { RIDER_KEYS } from './queries';

const VIBRATION = [0, 500, 300, 500, 300];

/** Offers the rider closed on this phone (accepted elsewhere, ignored, or expired). */
export const useDismissedOffers = create<{ ids: Set<string>; dismiss: (id: string) => void }>(
	(set, get) => ({
		ids: new Set(),
		dismiss: (id) => set({ ids: new Set(get().ids).add(id) }),
	}),
);

export const km = (m: number) => `${(m / 1000).toFixed(1)} km`;

/** Seconds until `iso`, ticking every second. */
export function useSecondsLeft(iso: string | null): number | null {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		if (!iso) return undefined;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [iso]);
	return iso ? Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000)) : null;
}

export function OfferAlarm() {
	const { t, rtl } = useLang();
	const queryClient = useQueryClient();
	const isRider = useSession((s) => s.user?.roles.includes('RIDER') ?? false);
	const mode = useSession((s) => s.prefs.mode);
	const dismissed = useDismissedOffers((s) => s.ids);
	const dismiss = useDismissedOffers((s) => s.dismiss);
	const offers = useQuery({
		queryKey: RIDER_KEYS.offers,
		queryFn: () => api.rider.offers(),
		enabled: isRider && mode === 'rider',
		refetchInterval: 15_000,
	});
	const offer = useMemo(
		() =>
			offers.data?.items.find(
				(o) => !dismissed.has(o.deliveryId) && new Date(o.expiresAt).getTime() > Date.now(),
			) ?? null,
		[offers.data, dismissed],
	);
	const left = useSecondsLeft(offer?.expiresAt ?? null);
	const player = useAudioPlayer(ringSound);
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

	const id = offer?.deliveryId;
	useEffect(() => {
		if (!id) return undefined;
		accept.reset();
		void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(
			() => undefined,
		);
		player.loop = true;
		player.volume = 1;
		player.play();
		Vibration.vibrate(VIBRATION, true);
		return () => {
			player.pause();
			Vibration.cancel();
		};
	}, [id, player]);

	// Time's up: the offer closes by itself.
	useEffect(() => {
		if (id && left === 0) dismiss(id);
	}, [id, left, dismiss]);

	if (!offer) return null;
	const busy = accept.isPending || decline.isPending;

	return (
		<Modal
			visible
			transparent={false}
			animationType="fade"
			onRequestClose={() => dismiss(offer.deliveryId)}>
			<View style={[styles.wrap, { direction: rtl ? 'rtl' : 'ltr' }]}>
				<View style={styles.icon}>
					<Ionicons name="bicycle" size={64} color={colors.ink.inverse} />
				</View>
				<AppText variant="title" center color={colors.ink.inverse}>
					{t('rider.newJob')}
				</AppText>
				<View style={styles.card}>
					<AppText variant="title" center color={colors.brand[600]}>
						{t('rider.offerFee', { fee: formatPKR(offer.riderFeePaisa) })}
					</AppText>
					<AppText center weight="semibold">
						{t('rider.offerFrom', { shop: offer.pickup.name })}
					</AppText>
					<AppText center color={colors.ink.muted}>
						{t('rider.offerDistance', {
							pickup: km(offer.pickup.distanceM),
							drop: km(offer.drop.distanceM),
						})}
					</AppText>
					<AppText center color={colors.ink.muted}>
						{[
							t(`vehicle.${offer.vehicleClass}`),
							t('rider.packages', { count: offer.packagesCount }),
							offer.isFragile ? t('rider.fragile') : null,
						]
							.filter(Boolean)
							.join(' · ')}
					</AppText>
					{offer.cashToCollectPaisa > 0 ? (
						<Notice tone="info">
							{t('rider.offerCash', { amount: formatPKR(offer.cashToCollectPaisa) })}
						</Notice>
					) : null}
					{left !== null ? (
						<AppText center weight="bold" color={colors.status.problem.fg}>
							{t('rider.expiresIn', { seconds: left })}
						</AppText>
					) : null}
				</View>
				{accept.isError ? <Notice tone="problem">{errorMessage(t, accept.error)}</Notice> : null}
				<Button
					testID="offer-accept"
					icon="checkmark-circle"
					title={t('rider.accept')}
					loading={accept.isPending}
					disabled={busy}
					onPress={() => accept.mutate(offer.deliveryId)}
				/>
				<Button
					kind="secondary"
					icon="close"
					title={t('rider.ignore')}
					disabled={busy}
					onPress={() => decline.mutate(offer.deliveryId)}
				/>
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	wrap: {
		flex: 1,
		backgroundColor: colors.brand[600],
		justifyContent: 'center',
		padding: space[6],
		gap: space[4],
	},
	icon: {
		alignSelf: 'center',
		width: 120,
		height: 120,
		borderRadius: radius.full,
		backgroundColor: 'rgba(255,255,255,0.18)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	card: {
		backgroundColor: colors.surface.DEFAULT,
		borderRadius: radius.lg,
		padding: space[4],
		gap: space[2],
	},
});
