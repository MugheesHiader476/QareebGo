/**
 * One weekly bill (M5): what it is for (each order), where to pay (QareebGo's Easypaisa/JazzCash
 * account from settings), and "I have paid" with the transaction ID and an optional screenshot.
 */
import { BILL_PAY_METHODS, formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { MoneyRow } from '@/components/market';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Chip,
	Header,
	Notice,
	Screen,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, space } from '@/theme';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';
import { statementText } from '@/shop/statement';
import { MONEY_KEY } from '../shop/earnings';

type Method = (typeof BILL_PAY_METHODS)[number];

export default function BillScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const { id } = useLocalSearchParams<{ id: string }>();
	const [open, setOpen] = useState(false);
	const [method, setMethod] = useState<Method>('EASYPAISA');
	const [reference, setReference] = useState('');
	const [proof, setProof] = useState<string | null>(null);
	const [proofBusy, setProofBusy] = useState(false);
	const [proofError, setProofError] = useState<string | null>(null);
	const bill = useQuery({ queryKey: ['bill', id], queryFn: () => api.money.bill(id) });
	const money = useQuery({ queryKey: MONEY_KEY, queryFn: () => api.money.overview() });
	const pay = useMutation({
		mutationFn: () =>
			api.money.payBill(id, {
				method,
				referenceNo: reference.trim(),
				...(proof ? { proofFileId: proof } : {}),
			}),
		onSuccess: () => {
			setOpen(false);
			void bill.refetch();
			void queryClient.invalidateQueries({ queryKey: MONEY_KEY });
		},
	});

	const screenshot = async () => {
		setProofError(null);
		setProofBusy(true);
		try {
			const file = await uploadPhoto(await takePhoto({ allowGallery: true }), 'DEPOSIT_PROOF');
			setProof(file.id);
		} catch (e) {
			if (!(e instanceof PhotoError && e.code === 'CANCELLED'))
				setProofError(e instanceof PhotoError ? t(`errors.${e.code}`) : errorMessage(t, e));
		} finally {
			setProofBusy(false);
		}
	};

	const b = bill.data?.bill;
	const payTo = money.data?.payTo ?? null;
	const canPay = b && (b.status === 'ISSUED' || b.status === 'PAYMENT_SUBMITTED');

	return (
		<Screen>
			<Header
				title={b ? t('money.bill', { from: b.periodStart, to: b.periodEnd }) : ''}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/shop/earnings'))}
			/>
			{bill.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{bill.isError ? <Notice tone="problem">{errorMessage(t, bill.error)}</Notice> : null}
			{b ? (
				<>
					<Card style={styles.gap}>
						<AppText
							weight="semibold"
							color={b.overdue ? colors.status.problem.fg : colors.ink.strong}>
							{b.overdue ? t('money.overdue') : t(`money.statuses.${b.status}`)}
						</AppText>
						<AppText color={colors.ink.muted}>
							{t('money.ordersCount', { count: b.ordersCount })}
						</AppText>
						<MoneyRow label={t('money.commission')} paisa={b.commissionPaisa} />
						{b.deliveryCutPaisa ? (
							<MoneyRow label={t('money.deliveryCut')} paisa={b.deliveryCutPaisa} />
						) : null}
						{b.creditsPaisa ? (
							<MoneyRow label={t('money.credits')} paisa={-b.creditsPaisa} />
						) : null}
						{b.carriedPaisa ? <MoneyRow label={t('money.carried')} paisa={b.carriedPaisa} /> : null}
						<MoneyRow label={t('money.total')} paisa={b.amountPaisa} strong />
						{b.status === 'ISSUED' ? (
							<AppText color={colors.ink.muted}>{t('money.due', { date: b.dueDate })}</AppText>
						) : null}
					</Card>
					{b.status === 'PAYMENT_SUBMITTED' ? <Notice tone="info">{t('money.sent')}</Notice> : null}
					{canPay ? (
						<Button
							testID="pay-bill"
							icon="wallet"
							title={t('money.pay')}
							onPress={() => {
								pay.reset();
								setOpen(true);
							}}
						/>
					) : null}
					<AppText variant="heading">{t('money.lines')}</AppText>
					<Card style={styles.gap}>
						{bill.data?.lines.map((l, i) => (
							<View key={`${l.at}-${i}`} style={styles.row}>
								<View style={styles.flex}>
									<AppText>
										{l.orderNo
											? t('statement.orderLineNoSale', { orderNo: l.orderNo })
											: t(`statement.kinds.${l.kind}`, { defaultValue: l.memo ?? l.kind })}
									</AppText>
									{l.orderItemsPaisa !== null ? (
										<AppText variant="small" color={colors.ink.muted}>
											{t('statement.saleOf', { sale: formatPKR(l.orderItemsPaisa) })}
										</AppText>
									) : null}
								</View>
								<AppText>{formatPKR(l.amountPaisa)}</AppText>
							</View>
						))}
					</Card>
					{bill.data ? (
						<Button
							kind="secondary"
							icon="share-social"
							title={t('statement.share')}
							onPress={() => void Share.share({ message: statementText(t, bill.data) })}
						/>
					) : null}
				</>
			) : null}

			<BottomSheet visible={open} onClose={() => setOpen(false)} title={t('money.payTitle')}>
				{payTo && b ? (
					<Card style={styles.gap}>
						<AppText>{t('money.payTo', { amount: formatPKR(b.amountPaisa) })}</AppText>
						<AppText weight="bold">{`${t(`money.methods.${payTo.method}`)} · ${payTo.accountNumber}`}</AppText>
						<AppText>{payTo.accountTitle}</AppText>
						{payTo.note ? (
							<AppText variant="small" color={colors.ink.muted}>
								{payTo.note}
							</AppText>
						) : null}
					</Card>
				) : (
					<Notice tone="info">{t('money.payToMissing')}</Notice>
				)}
				<AppText variant="label">{t('money.method')}</AppText>
				<View style={styles.chips}>
					{BILL_PAY_METHODS.map((m) => (
						<Chip
							key={m}
							label={t(`money.methods.${m}`)}
							selected={method === m}
							onPress={() => setMethod(m)}
						/>
					))}
				</View>
				<TextField
					label={t('money.reference')}
					value={reference}
					onChangeText={setReference}
					autoCapitalize="characters"
				/>
				<Button
					kind="secondary"
					icon={proof ? 'checkmark-circle' : 'image'}
					title={proof ? t('money.screenshotAdded') : t('money.screenshot')}
					loading={proofBusy}
					onPress={() => void screenshot()}
				/>
				{proofError ? <Notice tone="problem">{proofError}</Notice> : null}
				{pay.isError ? <Notice tone="problem">{errorMessage(t, pay.error)}</Notice> : null}
				<Button
					icon="send"
					title={t('money.send')}
					disabled={reference.trim().length < 3 || proofBusy}
					loading={pay.isPending}
					onPress={() => pay.mutate()}
				/>
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', gap: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
