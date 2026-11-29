/**
 * Shop order detail (docs/plan/10 §3.3): items to pack, buyer first name + area, note, and only
 * the buttons the server allows now (accept with packing time, reject with reason, packed,
 * request a rider or deliver myself, delivered with the buyer's 4-digit code, could not deliver,
 * returned, cancel). The rider part (search, pickup code, map) is in DeliveryPanel (M4).
 */
import {
	formatPKR,
	PREP_MINUTES_CHOICES,
	SHOP_REJECT_REASONS,
	type ShopOrderView,
} from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { ChatButton } from '@/components/chat-button';
import { MoneyRow, StatusPill, Timeline } from '@/components/market';
import {
	AppText,
	Avatar,
	BottomSheet,
	Button,
	Card,
	Chip,
	Divider,
	Header,
	IconButton,
	Notice,
	Screen,
	Skeleton,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { mmss, useCountdown } from '@/shop/countdown';
import { DeliveryPanel } from '@/shop/delivery-panel';
import { useRing } from '@/state/ring';
import { colors, space } from '@/theme';

const FAILED_REASONS = ['BUYER_UNREACHABLE', 'BUYER_REFUSED', 'WRONG_ADDRESS', 'OTHER'] as const;
type Reject = (typeof SHOP_REJECT_REASONS)[number];
type Sheet = 'accept' | 'reject' | 'cancel' | 'code' | 'failed' | null;

type Action =
	| { kind: 'accept'; prepMinutes: number }
	| { kind: 'reject' | 'cancel'; reason: Reject }
	| { kind: 'ready' | 'self_deliver' | 'returned' }
	| { kind: 'delivered'; code: string }
	| { kind: 'failed'; reason: (typeof FAILED_REASONS)[number] };

function run(id: string, a: Action): Promise<ShopOrderView> {
	const o = api.shopOrders;
	switch (a.kind) {
		case 'accept':
			return o.accept(id, a.prepMinutes);
		case 'reject':
			return o.reject(id, a.reason);
		case 'cancel':
			return o.cancel(id, a.reason);
		case 'ready':
			return o.ready(id);
		case 'self_deliver':
			return o.selfDeliver(id);
		case 'returned':
			return o.returned(id);
		case 'delivered':
			return o.delivered(id, a.code);
		case 'failed':
			return o.failed(id, a.reason);
	}
}

export default function ShopOrderScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const { id } = useLocalSearchParams<{ id: string }>();
	const stopRing = useRing((s) => s.stop);
	const [sheet, setSheet] = useState<Sheet>(null);
	const [code, setCode] = useState('');
	const order = useQuery({
		queryKey: ORDER_KEYS.shopOrder(id),
		queryFn: () => api.shopOrders.get(id),
		// While a rider is being found or is on the way, keep the card fresh (live hints come too).
		refetchInterval: (q) =>
			q.state.data?.delivery &&
			!['DELIVERED', 'RETURNED', 'CANCELLED'].includes(q.state.data.delivery.status)
				? 15_000
				: false,
	});
	const act = useMutation({
		mutationFn: (a: Action) => run(id, a),
		onSuccess: (o) => {
			queryClient.setQueryData(ORDER_KEYS.shopOrder(id), o);
			invalidateOrder(id);
			setSheet(null);
			setCode('');
		},
		onError: (error: { code?: string }) => {
			if (error.code === 'ORDER_CHANGED' || error.code === 'ORDER_NOT_ALLOWED')
				void order.refetch();
		},
	});
	const left = useCountdown(order.data?.respondWithinSec ?? null, order.dataUpdatedAt);

	// Opening the order answers the alarm.
	useEffect(() => stopRing(id), [id, stopRing]);

	const o = order.data;
	const can = (a: ShopOrderView['actions'][number]) => o?.actions.includes(a) ?? false;
	const busy = act.isPending;
	const openSheet = (next: Exclude<Sheet, null>) => {
		act.reset();
		setCode('');
		setSheet(next);
	};

	return (
		<Screen>
			<Header
				title={o ? `#${o.orderNo}` : ''}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/shop/orders'))}
			/>
			{order.isPending ? <Skeleton rows={3} height={110} /> : null}
			{order.isError ? <Notice tone="problem">{errorMessage(t, order.error)}</Notice> : null}
			{act.isError && sheet === null ? (
				<Notice tone="problem">{errorMessage(t, act.error)}</Notice>
			) : null}
			{o ? (
				<>
					<Card style={styles.statusCard}>
						<View style={styles.row}>
							<AppText variant="heading" color={colors.ink.strong} style={styles.flex}>
								{t(`status.${o.status}`)}
							</AppText>
							<StatusPill status={o.status} />
						</View>
						{left !== null && o.status === 'PLACED' ? (
							<View style={styles.countdown}>
								<Ionicons name="timer-outline" size={22} color={colors.status.pending.fg} />
								<AppText variant="heading" color={colors.status.pending.fg}>
									{t('shopOrders.respondIn', { time: mmss(left) })}
								</AppText>
							</View>
						) : null}
						{can('accept') || can('reject') ? (
							<View style={styles.decision}>
								{can('reject') ? (
									<View style={styles.flex}>
										<Button
											kind="danger"
											icon="close"
											title={t('shopOrders.reject')}
											disabled={busy}
											onPress={() => openSheet('reject')}
										/>
									</View>
								) : null}
								{can('accept') ? (
									<View style={styles.accept}>
										<Button
											testID="accept"
											icon="checkmark"
											title={t('shopOrders.accept')}
											disabled={busy}
											onPress={() => openSheet('accept')}
										/>
									</View>
								) : null}
							</View>
						) : null}
					</Card>

					<Card style={styles.gap}>
						<AppText variant="small" weight="semibold" color={colors.ink.muted}>
							{t('orders.items', { count: o.items.reduce((n, i) => n + i.quantity, 0) })}
						</AppText>
						{o.items.map((i) => (
							<View key={i.productId} style={styles.row}>
								<View style={styles.qty}>
									<AppText weight="bold" color={colors.ink.strong}>{`${i.quantity}×`}</AppText>
								</View>
								<View style={styles.flex}>
									<AppText color={colors.ink.strong}>{i.name}</AppText>
									{i.unitLabel ? (
										<AppText variant="small" color={colors.ink.muted}>
											{i.unitLabel}
										</AppText>
									) : null}
								</View>
								<AppText color={colors.ink.strong}>{formatPKR(i.lineTotalPaisa)}</AppText>
							</View>
						))}
						<Divider />
						<MoneyRow label={t('checkout.subtotal')} paisa={o.itemsSubtotalPaisa} />
						<MoneyRow label={t('orders.total')} paisa={o.totalPaisa} strong />
					</Card>

					<Card style={styles.gap}>
						<View style={styles.row}>
							<Avatar name={o.buyer.firstName} size={44} color={colors.ink.subtle} />
							<View style={styles.flex}>
								<AppText variant="small" color={colors.ink.muted}>
									{t('shopOrders.buyer')}
								</AppText>
								<AppText weight="bold" color={colors.ink.strong}>
									{[o.buyer.firstName, o.buyer.areaName].filter(Boolean).join(' · ')}
								</AppText>
							</View>
							{o.buyer.phone ? (
								<IconButton
									icon="call"
									label={t('shopOrders.callBuyer')}
									color={colors.brand[600]}
									onPress={() => void Linking.openURL(`tel:${o.buyer.phone}`)}
								/>
							) : null}
						</View>
						<Divider />
						<View style={styles.rowTop}>
							<Ionicons name="location-outline" size={18} color={colors.ink.muted} />
							<View style={styles.flex}>
								<AppText variant="small" color={colors.ink.muted}>
									{t('shopOrders.deliverTo')}
								</AppText>
								<AppText color={colors.ink.strong}>{o.addressText}</AppText>
							</View>
						</View>
						{o.note ? (
							<View style={styles.note}>
								<Ionicons name="chatbox-ellipses-outline" size={16} color={colors.ink.muted} />
								<AppText color={colors.ink.DEFAULT} style={styles.flex}>
									{o.note}
								</AppText>
							</View>
						) : null}
						<AppText variant="small" color={colors.ink.muted}>
							{o.fulfilment === 'SHOP_DELIVERY' ? t('orders.shopDelivers') : t('orders.riderLater')}
						</AppText>
					</Card>

					<ChatButton orderId={o.id} as="shop" unread={o.chatUnread ?? 0} />
					{can('ready') ? (
						<Button
							testID="ready"
							icon="cube"
							title={t('shopOrders.ready')}
							loading={busy}
							onPress={() => act.mutate({ kind: 'ready' })}
						/>
					) : null}
					<DeliveryPanel
						order={o}
						onChange={(next) => {
							queryClient.setQueryData(ORDER_KEYS.shopOrder(id), next);
							invalidateOrder(id);
						}}
					/>
					{can('self_deliver') ? (
						<Button
							testID="self-deliver"
							kind="secondary"
							icon="bicycle"
							title={t('shopOrders.selfDeliver')}
							loading={busy}
							onPress={() => act.mutate({ kind: 'self_deliver' })}
						/>
					) : null}
					{can('delivered') ? (
						<>
							<Notice tone="info">
								{t('shopOrders.collect', { total: formatPKR(o.totalPaisa) })}
							</Notice>
							<Button
								testID="delivered"
								icon="checkmark-done-circle"
								title={t('shopOrders.delivered')}
								disabled={busy}
								onPress={() => openSheet('code')}
							/>
						</>
					) : null}
					{can('failed') ? (
						<Button
							kind="secondary"
							icon="alert-circle"
							title={t('shopOrders.failed')}
							disabled={busy}
							onPress={() => openSheet('failed')}
						/>
					) : null}
					{can('returned') ? (
						<Button
							kind="secondary"
							icon="return-down-back"
							title={t('shopOrders.returned')}
							loading={busy}
							onPress={() => act.mutate({ kind: 'returned' })}
						/>
					) : null}
					{can('cancel') ? (
						<Button
							kind="danger"
							icon="trash"
							title={t('shopOrders.cancel')}
							disabled={busy}
							onPress={() => openSheet('cancel')}
						/>
					) : null}

					<Card style={styles.gap}>
						<AppText variant="heading" color={colors.ink.strong}>
							{t('orders.history')}
						</AppText>
						<Timeline events={o.timeline} />
					</Card>
				</>
			) : null}

			<BottomSheet
				visible={sheet === 'accept'}
				onClose={() => setSheet(null)}
				title={t('shopOrders.prepTitle')}>
				{act.isError ? <Notice tone="problem">{errorMessage(t, act.error)}</Notice> : null}
				<View style={styles.chips}>
					{PREP_MINUTES_CHOICES.map((m) => (
						<Chip
							key={m}
							label={t('shopOrders.minutes', { minutes: m })}
							onPress={() => !busy && act.mutate({ kind: 'accept', prepMinutes: m })}
						/>
					))}
				</View>
				{busy ? <ActivityIndicator color={colors.brand[600]} /> : null}
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'reject' || sheet === 'cancel'}
				onClose={() => setSheet(null)}
				title={t('shopOrders.rejectTitle')}>
				{act.isError ? <Notice tone="problem">{errorMessage(t, act.error)}</Notice> : null}
				{SHOP_REJECT_REASONS.map((r) => (
					<Button
						key={r}
						kind="secondary"
						title={t(`shopOrders.reasons.${r}`)}
						disabled={busy}
						onPress={() =>
							act.mutate({ kind: sheet === 'cancel' ? 'cancel' : 'reject', reason: r })
						}
					/>
				))}
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'failed'}
				onClose={() => setSheet(null)}
				title={t('shopOrders.failedTitle')}>
				{act.isError ? <Notice tone="problem">{errorMessage(t, act.error)}</Notice> : null}
				{FAILED_REASONS.map((r) => (
					<Button
						key={r}
						kind="secondary"
						title={t(`shopOrders.failedReasons.${r}`)}
						disabled={busy}
						onPress={() => act.mutate({ kind: 'failed', reason: r })}
					/>
				))}
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'code'}
				onClose={() => setSheet(null)}
				title={t('shopOrders.codeTitle')}>
				<AppText color={colors.ink.muted}>{t('shopOrders.codeHelp')}</AppText>
				<TextField
					testID="code-input"
					label={t('shopOrders.codeLabel')}
					value={code}
					onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))}
					keyboardType="number-pad"
					maxLength={4}
					error={act.isError ? errorMessage(t, act.error) : null}
				/>
				<Button
					testID="code-confirm"
					icon="checkmark-circle"
					title={t('shopOrders.confirm')}
					disabled={code.length !== 4}
					loading={busy}
					onPress={() => act.mutate({ kind: 'delivered', code })}
				/>
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
	statusCard: { gap: space[3] },
	countdown: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		padding: space[3],
		borderRadius: 14,
		backgroundColor: colors.status.pending.bg,
	},
	decision: { flexDirection: 'row', gap: space[3] },
	accept: { flex: 1.6 },
	qty: {
		minWidth: 40,
		height: 32,
		paddingHorizontal: 6,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.soft,
	},
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	note: {
		flexDirection: 'row',
		gap: space[2],
		padding: space[3],
		borderRadius: 12,
		backgroundColor: colors.surface.soft,
	},
});
