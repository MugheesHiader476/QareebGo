/**
 * Rider earnings (docs/plan/10 §3.4): fees from delivered jobs (today / week / all time), cash
 * carried, and past jobs. How fees are paid out is decided with the owner for M5 (Q-09).
 */
import { formatPKR } from '@qareebgo/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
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
import { colors, radius, space } from '@/theme';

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
			{earnings.isError ? (
				<>
					<Notice tone="problem">{errorMessage(t, earnings.error)}</Notice>
					<Button
						kind="secondary"
						icon="refresh"
						title={t('common.retry')}
						onPress={() => void earnings.refetch()}
					/>
				</>
			) : null}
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
					{/* Own earnings first; shop cash below and labelled separately — cash is not earnings. */}
					<View style={styles.hero} accessible>
						<AppText variant="small" weight="semibold" color={colors.ink.muted}>
							{`${t('rider.earningsFor')} · ${t(`rider.${period}`)}`}
						</AppText>
						<AppText variant="display" color={colors.ink.strong}>
							{formatPKR(e[period].feesPaisa)}
						</AppText>
						<AppText color={colors.ink.muted}>
							{t('rider.jobsCount', { count: e[period].jobs })}
						</AppText>
					</View>
					<Card style={styles.gap}>
						<View style={styles.cashHead}>
							<AppText weight="semibold" color={colors.ink.strong} style={styles.flex}>
								{t('rider.cashHeld')}
							</AppText>
							<AppText variant="heading" color={colors.ink.strong}>
								{formatPKR(e.cashInHandPaisa)}
							</AppText>
						</View>
						<View
							style={styles.meter}
							accessibilityRole="progressbar"
							accessibilityValue={{ min: 0, max: 100, now: Math.round(used * 100) }}>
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
							{t('rider.cashHeldHint', { limit: formatPKR(e.cashLimitPaisa) })}
						</AppText>
						<View style={styles.note}>
							<Ionicons name="information-circle-outline" size={18} color={colors.ink.muted} />
							<AppText variant="small" color={colors.ink.DEFAULT} style={styles.flex}>
								{t('rider.earningsNote')}
							</AppText>
						</View>
					</Card>
				</>
			) : null}

			<SectionHeader title={t('rider.history')} />
			{history.data && jobs.length === 0 ? (
				<EmptyState icon="bicycle-outline" title={t('rider.noHistory')} />
			) : null}
			{jobs.length > 0 ? (
				<View style={styles.list}>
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
										<AppText weight="semibold" color={done ? colors.ink.strong : colors.ink.muted}>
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
	hero: { gap: 2, paddingVertical: space[2] },
	cashHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
	note: {
		flexDirection: 'row',
		gap: space[2],
		alignItems: 'flex-start',
		paddingTop: space[2],
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.surface.lineStrong,
	},
	meter: { height: 8, borderRadius: 4, backgroundColor: colors.surface.line, overflow: 'hidden' },
	meterFill: { height: 8, borderRadius: 4 },
	list: {
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
		paddingHorizontal: space[4],
	},
	job: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		paddingVertical: space[3],
		minHeight: 64,
	},
	end: { alignItems: 'flex-end' },
});
