/**
 * Shop "Money" tab (M5; owner model D-074): buyers pay the shop directly, so this shows what the
 * shop owes QareebGo (commission + delivery share), the weekly bills, cash riders still have to
 * bring back, and complaints.
 */
import { formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

export const MONEY_KEY = ['shop-money'] as const;

export default function MoneyScreen() {
	const { t } = useLang();
	const money = useQuery({ queryKey: MONEY_KEY, queryFn: () => api.money.overview() });
	const cash = useMutation({
		mutationFn: (orderId: string) => api.money.riderCashReturned(orderId),
		onSuccess: () => void money.refetch(),
	});
	const m = money.data;
	const tone =
		m?.balance.state === 'OWES'
			? colors.status.problem
			: m?.balance.state === 'CREDIT'
				? colors.status.done
				: colors.status.done;

	return (
		<Screen>
			<ModeBadge mode="shop" />
			<Header title={t('money.title')} />
			{money.isPending ? <ActivityIndicator color={colors.mode.shop} /> : null}
			{money.isError ? <Notice tone="problem">{errorMessage(t, money.error)}</Notice> : null}
			{m ? (
				<>
					<Card style={[styles.gap, { backgroundColor: tone.bg }]}>
						<AppText color={tone.fg}>
							{m.balance.state === 'OWES'
								? t('money.owes')
								: m.balance.state === 'CREDIT'
									? t('money.credit')
									: t('money.settled')}
						</AppText>
						{m.balance.state !== 'SETTLED' ? (
							<AppText variant="title" color={tone.fg}>
								{formatPKR(m.balance.amountPaisa)}
							</AppText>
						) : null}
						<AppText variant="small" color={colors.ink.muted}>
							{t('money.thisWeek', {
								count: m.currentWeek.ordersCount,
								amount: formatPKR(m.currentWeek.chargesPaisa),
							})}
						</AppText>
					</Card>
					<AppText variant="small" color={colors.ink.muted}>
						{t('money.howItWorks')}
					</AppText>

					{m.cashWithRiders.length ? (
						<Card style={styles.gap}>
							<AppText variant="label">{t('money.cashWithRiders')}</AppText>
							{cash.isError ? <Notice tone="problem">{errorMessage(t, cash.error)}</Notice> : null}
							{m.cashWithRiders.map((c) => (
								<View key={c.deliveryId} style={styles.gap}>
									<AppText>
										{t('money.cashFrom', {
											rider: c.riderName,
											orderNo: c.orderNo,
											amount: formatPKR(c.amountPaisa),
										})}
									</AppText>
									<Button
										compact
										kind="secondary"
										icon="cash"
										title={t('money.cashReturned')}
										loading={cash.isPending && cash.variables === c.orderId}
										disabled={cash.isPending}
										onPress={() => cash.mutate(c.orderId)}
									/>
								</View>
							))}
						</Card>
					) : null}

					<AppText variant="heading">{t('money.bills')}</AppText>
					{m.bills.length === 0 ? (
						<AppText color={colors.ink.muted}>{t('money.noBills')}</AppText>
					) : null}
					{m.bills.map((b) => (
						<Pressable
							key={b.id}
							accessibilityRole="button"
							onPress={() => router.push({ pathname: '/bill/[id]', params: { id: b.id } })}
							style={styles.bill}>
							<View style={styles.flex}>
								<AppText weight="semibold">
									{t('money.bill', { from: b.periodStart, to: b.periodEnd })}
								</AppText>
								<AppText
									variant="small"
									color={b.overdue ? colors.status.problem.fg : colors.ink.muted}>
									{b.overdue ? t('money.overdue') : t(`money.statuses.${b.status}`)}
									{b.status === 'ISSUED' ? ` · ${t('money.due', { date: b.dueDate })}` : ''}
								</AppText>
							</View>
							<AppText weight="bold">{formatPKR(b.amountPaisa)}</AppText>
						</Pressable>
					))}

					<Button
						kind="secondary"
						icon="chatbubbles"
						title={t('money.complaints')}
						onPress={() => router.push('/complaints')}
					/>
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	bill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[3],
		minHeight: 56,
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
});
