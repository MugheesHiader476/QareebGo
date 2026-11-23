/**
 * Shop "Money" tab (M5; owner model D-074): buyers pay the shop directly, so this shows what the
 * shop owes QareebGo (commission + delivery share), the weekly bills, cash riders still have to
 * bring back, and complaints.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState } from '@/components/market';
import {
	AppText,
	Avatar,
	Button,
	Card,
	Header,
	ListGroup,
	ListRow,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, space } from '@/theme';

export const MONEY_KEY = ['shop-money'] as const;

export default function MoneyScreen() {
	const { t } = useLang();
	const money = useQuery({ queryKey: MONEY_KEY, queryFn: () => api.money.overview() });
	const cash = useMutation({
		mutationFn: (orderId: string) => api.money.riderCashReturned(orderId),
		onSuccess: () => void money.refetch(),
	});
	const m = money.data;
	const owes = m?.balance.state === 'OWES';

	return (
		<Screen>
			<Header title={t('money.title')} />
			{money.isPending ? <Skeleton rows={3} height={96} /> : null}
			{money.isError ? <Notice tone="problem">{errorMessage(t, money.error)}</Notice> : null}
			{m ? (
				<>
					<View style={styles.wallet}>
						<View style={styles.row}>
							<Ionicons name="wallet-outline" size={18} color="rgba(255,255,255,0.8)" />
							<AppText variant="small" weight="semibold" color="rgba(255,255,255,0.8)">
								{m.balance.state === 'OWES'
									? t('money.owes')
									: m.balance.state === 'CREDIT'
										? t('money.credit')
										: t('money.settled')}
							</AppText>
						</View>
						<AppText variant="title" color={colors.ink.inverse} style={styles.amount}>
							{m.balance.state === 'SETTLED' ? formatPKR(0) : formatPKR(m.balance.amountPaisa)}
						</AppText>
						<View style={[styles.weekPill, owes && styles.weekPillOwes]}>
							<AppText variant="small" weight="semibold" color={colors.ink.inverse}>
								{t('money.thisWeek', {
									count: m.currentWeek.ordersCount,
									amount: formatPKR(m.currentWeek.chargesPaisa),
								})}
							</AppText>
						</View>
					</View>
					<View style={styles.note}>
						<Ionicons name="information-circle-outline" size={16} color={colors.ink.muted} />
						<AppText variant="small" color={colors.ink.muted} style={styles.flex}>
							{t('money.howItWorks')}
						</AppText>
					</View>

					{m.cashWithRiders.length ? (
						<>
							<SectionHeader title={t('money.cashWithRiders')} />
							{cash.isError ? <Notice tone="problem">{errorMessage(t, cash.error)}</Notice> : null}
							{m.cashWithRiders.map((c) => (
								<Card key={c.deliveryId} style={styles.cashCard}>
									<View style={styles.row}>
										<Avatar name={c.riderName} size={40} color={colors.ink.subtle} />
										<View style={styles.flex}>
											<AppText weight="bold" color={colors.ink.strong}>
												{formatPKR(c.amountPaisa)}
											</AppText>
											<AppText variant="small" color={colors.ink.muted}>
												{t('money.cashFrom', {
													rider: c.riderName,
													orderNo: c.orderNo,
													amount: formatPKR(c.amountPaisa),
												})}
											</AppText>
										</View>
									</View>
									<Button
										compact
										icon="checkmark"
										title={t('money.cashReturned')}
										loading={cash.isPending && cash.variables === c.orderId}
										disabled={cash.isPending}
										onPress={() => cash.mutate(c.orderId)}
									/>
								</Card>
							))}
						</>
					) : null}

					<SectionHeader title={t('money.bills')} />
					{m.bills.length === 0 ? (
						<EmptyState icon="document-text-outline" title={t('money.noBills')} />
					) : (
						<ListGroup>
							{m.bills.map((b, i) => (
								<ListRow
									key={b.id}
									icon="document-text-outline"
									iconColor={b.overdue ? colors.status.problem.fg : colors.brand[600]}
									title={t('money.bill', { from: b.periodStart, to: b.periodEnd })}
									subtitle={`${b.overdue ? t('money.overdue') : t(`money.statuses.${b.status}`)}${
										b.status === 'ISSUED' ? ` · ${t('money.due', { date: b.dueDate })}` : ''
									}`}
									value={formatPKR(b.amountPaisa)}
									last={i === m.bills.length - 1}
									onPress={() => router.push({ pathname: '/bill/[id]', params: { id: b.id } })}
								/>
							))}
						</ListGroup>
					)}

					<ListGroup>
						<ListRow
							icon="chatbubbles-outline"
							title={t('money.complaints')}
							onPress={() => router.push('/complaints')}
							last
						/>
					</ListGroup>
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
	wallet: {
		gap: space[2],
		padding: space[5],
		borderRadius: 22,
		backgroundColor: colors.ink.strong,
	},
	amount: { fontSize: 36, lineHeight: 46 },
	weekPill: {
		alignSelf: 'flex-start',
		paddingHorizontal: space[3],
		paddingVertical: 6,
		borderRadius: 99,
		backgroundColor: 'rgba(255,255,255,0.14)',
		marginTop: space[1],
	},
	weekPillOwes: { backgroundColor: 'rgba(180,35,24,0.55)' },
	note: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
	cashCard: { gap: space[3] },
});
