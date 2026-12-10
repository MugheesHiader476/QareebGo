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
	AnchorPanel,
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
	const owes = m?.balance.state === 'OWES';

	return (
		<Screen>
			<Header title={t('money.title')} />
			{money.isPending ? <Skeleton rows={3} height={96} /> : null}
			{money.isError ? (
				<>
					<Notice tone="problem">{errorMessage(t, money.error)}</Notice>
					<Button
						kind="secondary"
						icon="refresh"
						title={t('common.retry')}
						onPress={() => void money.refetch()}
					/>
				</>
			) : null}
			{m ? (
				<>
					{/* One balance, named for what it is: the shop's account with QareebGo (D-074). */}
					<AnchorPanel testID="money-balance">
						<AppText variant="small" weight="semibold" color={colors.deep.muted}>
							{t('money.balanceTitle')}
						</AppText>
						<AppText variant="display" color={colors.ink.inverse}>
							{m.balance.state === 'SETTLED' ? formatPKR(0) : formatPKR(m.balance.amountPaisa)}
						</AppText>
						<View style={[styles.state, owes && styles.stateOwes]}>
							<Ionicons
								name={owes ? 'alert-circle' : 'checkmark-circle'}
								size={16}
								color={owes ? colors.status.problem.fg : colors.status.done.fg}
							/>
							<AppText
								variant="small"
								weight="semibold"
								color={owes ? colors.status.problem.fg : colors.status.done.fg}>
								{m.balance.state === 'OWES'
									? t('money.owes')
									: m.balance.state === 'CREDIT'
										? t('money.credit')
										: t('money.settled')}
							</AppText>
						</View>
					</AnchorPanel>

					<ListGroup title={t('money.weekTitle')}>
						<ListRow
							icon="bag-check-outline"
							iconColor={colors.ink.muted}
							title={t('money.weekOrders')}
							value={String(m.currentWeek.ordersCount)}
							strongValue
						/>
						<ListRow
							icon="receipt-outline"
							iconColor={colors.ink.muted}
							title={t('money.weekCharges')}
							subtitle={t('money.weekChargesHint')}
							value={formatPKR(m.currentWeek.chargesPaisa)}
							strongValue
							last
						/>
					</ListGroup>
					<View style={styles.note}>
						<Ionicons name="information-circle-outline" size={18} color={colors.ink.muted} />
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
										<Avatar name={c.riderName} size={40} color={colors.deep.soft} />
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
									strongValue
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
	state: {
		alignSelf: 'flex-start',
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: space[3],
		paddingVertical: 4,
		borderRadius: radius.full,
		backgroundColor: colors.status.done.bg,
	},
	stateOwes: { backgroundColor: colors.status.problem.bg },
	note: {
		flexDirection: 'row',
		gap: space[2],
		alignItems: 'flex-start',
		paddingHorizontal: space[1],
	},
	cashCard: { gap: space[3] },
});
