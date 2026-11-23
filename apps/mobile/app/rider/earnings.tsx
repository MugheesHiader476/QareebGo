/**
 * Rider earnings (docs/plan/10 §3.4): fees from delivered jobs (today / week / all time), cash
 * carried, and past jobs. How fees are paid out is decided with the owner for M5 (Q-09).
 */
import { formatPKR } from '@qareebgo/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState, formatWhen } from '@/components/market';
import {
	AppText,
	Button,
	Card,
	Divider,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Segmented,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { RIDER_KEYS } from '@/rider/queries';
import { colors, shadow, space } from '@/theme';

type Period = 'today' | 'week' | 'total';

export default function EarningsScreen() {
	const { t, lang } = useLang();
	const [period, setPeriod] = useState<Period>('today');
	const earnings = useQuery({ queryKey: RIDER_KEYS.earnings, queryFn: () => api.rider.earnings() });
	const history = useInfiniteQuery({
		queryKey: RIDER_KEYS.history,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.rider.history(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const e = earnings.data;
	const jobs = history.data?.pages.flatMap((p) => p.items) ?? [];
	const used = e && e.cashLimitPaisa > 0 ? Math.min(1, e.cashInHandPaisa / e.cashLimitPaisa) : 0;

	return (
		<Screen>
			<Header title={t('tabs.earnings')} />
			{earnings.isPending ? <Skeleton rows={2} height={120} /> : null}
			{earnings.isError ? <Notice tone="problem">{errorMessage(t, earnings.error)}</Notice> : null}
			{e ? (
				<>
					<Segmented<Period>
						value={period}
						onChange={setPeriod}
						options={(['today', 'week', 'total'] as const).map((k) => ({
							value: k,
							label: t(`rider.${k}`),
						}))}
					/>
					<Card style={styles.hero}>
						<AppText variant="small" color={colors.ink.muted}>
							{t(`rider.${period}`)}
						</AppText>
						<AppText variant="title" color={colors.ink.strong} style={styles.amount}>
							{formatPKR(e[period].feesPaisa)}
						</AppText>
						<AppText color={colors.ink.muted}>
							{t('rider.jobsCount', { count: e[period].jobs })}
						</AppText>
					</Card>
					<Card style={styles.gap}>
						<AppText weight="semibold" color={colors.ink.strong}>
							{t('rider.cashInHand', {
								amount: formatPKR(e.cashInHandPaisa),
								limit: formatPKR(e.cashLimitPaisa),
							})}
						</AppText>
						<View style={styles.meter}>
							<View
								style={[
									styles.meterFill,
									{
										width: `${Math.round(used * 100)}%`,
										backgroundColor: used > 0.8 ? colors.status.problem.fg : colors.brand[600],
									},
								]}
							/>
						</View>
						<AppText variant="small" color={colors.ink.muted}>
							{t('rider.earningsNote')}
						</AppText>
					</Card>
				</>
			) : null}

			<SectionHeader title={t('rider.history')} />
			{history.data && jobs.length === 0 ? (
				<EmptyState icon="bicycle-outline" title={t('rider.noHistory')} />
			) : null}
			{jobs.length > 0 ? (
				<View style={[styles.list, shadow.card]}>
					{jobs.map((j, i) => {
						const done = j.status === 'DELIVERED';
						return (
							<View key={j.deliveryId}>
								{i > 0 ? <Divider /> : null}
								<View style={styles.job}>
									<View style={styles.flex}>
										<AppText weight="semibold" color={colors.ink.strong}>
											{j.shopName}
										</AppText>
										<AppText variant="small" color={colors.ink.muted}>
											{`#${j.orderNo} · ${formatWhen(j.at, lang)}`}
										</AppText>
									</View>
									<View style={styles.end}>
										<AppText weight="bold" color={done ? colors.ink.strong : colors.ink.subtle}>
											{done ? formatPKR(j.riderFeePaisa) : '—'}
										</AppText>
										<AppText
											variant="small"
											color={done ? colors.status.done.fg : colors.status.problem.fg}>
											{t(`deliveryStatus.${j.status}`)}
										</AppText>
									</View>
								</View>
							</View>
						);
					})}
				</View>
			) : null}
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
	flex: { flex: 1 },
	gap: { gap: space[2] },
	hero: { gap: 2, paddingVertical: space[5] },
	amount: { fontSize: 36, lineHeight: 46 },
	meter: { height: 8, borderRadius: 4, backgroundColor: colors.surface.soft, overflow: 'hidden' },
	meterFill: { height: 8, borderRadius: 4 },
	list: { borderRadius: 18, backgroundColor: colors.surface.DEFAULT, paddingHorizontal: space[4] },
	job: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3] },
	end: { alignItems: 'flex-end' },
});
