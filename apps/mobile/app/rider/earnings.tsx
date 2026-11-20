/**
 * Rider earnings (docs/plan/10 §3.4): fees from delivered jobs (today / week / all time), cash
 * carried, and past jobs. How fees are paid out is decided with the owner for M5 (Q-09).
 */
import { formatPKR } from '@qareebgo/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { RIDER_KEYS } from '@/rider/queries';
import { colors, space } from '@/theme';

export default function EarningsScreen() {
	const { t, lang } = useLang();
	const earnings = useQuery({ queryKey: RIDER_KEYS.earnings, queryFn: () => api.rider.earnings() });
	const history = useInfiniteQuery({
		queryKey: RIDER_KEYS.history,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.rider.history(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const e = earnings.data;
	const jobs = history.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<Screen>
			<ModeBadge mode="rider" />
			<Header title={t('tabs.earnings')} />
			{earnings.isPending ? <ActivityIndicator color={colors.mode.rider} /> : null}
			{earnings.isError ? <Notice tone="problem">{errorMessage(t, earnings.error)}</Notice> : null}
			{e ? (
				<>
					<View style={styles.row}>
						{(['today', 'week', 'total'] as const).map((k) => (
							<Card key={k} style={styles.tile}>
								<AppText variant="small" color={colors.ink.muted}>
									{t(`rider.${k}`)}
								</AppText>
								<AppText variant="heading" color={colors.mode.rider}>
									{formatPKR(e[k].feesPaisa)}
								</AppText>
								<AppText variant="small">{t('rider.jobsCount', { count: e[k].jobs })}</AppText>
							</Card>
						))}
					</View>
					<Card>
						<AppText>
							{t('rider.cashInHand', {
								amount: formatPKR(e.cashInHandPaisa),
								limit: formatPKR(e.cashLimitPaisa),
							})}
						</AppText>
					</Card>
					<AppText variant="small" color={colors.ink.muted}>
						{t('rider.earningsNote')}
					</AppText>
				</>
			) : null}

			<AppText variant="heading">{t('rider.history')}</AppText>
			{history.data && jobs.length === 0 ? (
				<AppText color={colors.ink.muted}>{t('rider.noHistory')}</AppText>
			) : null}
			{jobs.map((j) => (
				<Card key={j.deliveryId} style={styles.gap}>
					<View style={styles.between}>
						<AppText weight="semibold">{j.orderNo}</AppText>
						<AppText
							color={j.status === 'DELIVERED' ? colors.status.done.fg : colors.status.problem.fg}>
							{t(`deliveryStatus.${j.status}`)}
						</AppText>
					</View>
					<AppText color={colors.ink.muted}>{`${j.shopName} · ${formatWhen(j.at, lang)}`}</AppText>
					{j.status === 'DELIVERED' ? <AppText>{formatPKR(j.riderFeePaisa)}</AppText> : null}
				</Card>
			))}
			{history.hasNextPage ? (
				<Button
					kind="secondary"
					title={t('browse.loadMore')}
					loading={history.isFetchingNextPage}
					onPress={() => void history.fetchNextPage()}
				/>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space[1] },
	row: { flexDirection: 'row', gap: space[2] },
	tile: { flex: 1, gap: space[1], padding: space[3] },
	between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
