/**
 * Buyer order tracking (docs/plan/10 §3.2): status, delivery code (only once the parcel can be
 * handed over), items and total, step history, cancel while the shop has not started, call shop.
 * Rider delivery (M4): rider card once assigned; live map with the rider only after pickup.
 * Updates live (socket hint → refetch) and every 15–30 s as a fallback.
 */
import { BUYER_CANCEL_REASONS, formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AfterSales } from '@/buyer/after-sales';
import { LiveMap } from '@/components/map';
import { NoScreenshots } from '@/components/no-screenshots';
import { CallButton, MoneyRow, StatusPill, Timeline, useLocalName } from '@/components/market';
import { AppText, BottomSheet, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { colors, radius, space } from '@/theme';

const ACTIVE = new Set(['PLACED', 'CONFIRMED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']);

export default function OrderScreen() {
	const { t } = useLang();
	const name = useLocalName();
	const queryClient = useQueryClient();
	const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
	const [cancelling, setCancelling] = useState(false);
	const order = useQuery({
		queryKey: ORDER_KEYS.order(id),
		queryFn: () => api.orders.get(id),
		// Rider on the way: every 15 s (the live hint moves the marker in between); else 30 s.
		refetchInterval: (q) =>
			q.state.data?.delivery?.riderLocation
				? 15_000
				: q.state.data && ACTIVE.has(q.state.data.status)
					? 30_000
					: false,
	});
	const cancel = useMutation({
		mutationFn: (reason: (typeof BUYER_CANCEL_REASONS)[number]) => api.orders.cancel(id, reason),
		onSuccess: (o) => {
			queryClient.setQueryData(ORDER_KEYS.order(id), o);
			invalidateOrder(id);
			setCancelling(false);
		},
	});
	const o = order.data;

	return (
		<Screen>
			<Header
				title={o ? t('orders.order', { orderNo: o.orderNo }) : ''}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/buyer/orders'))}
			/>
			{order.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{order.isError ? <Notice tone="problem">{errorMessage(t, order.error)}</Notice> : null}
			{o ? (
				<>
					{placed && o.status === 'PLACED' ? (
						<Notice tone="success">
							{`${t('orders.placedTitle')} ${t('orders.placedBody', { shop: name(o.shop) })}`}
						</Notice>
					) : null}
					<View style={styles.row}>
						<StatusPill status={o.status} />
						{o.prepMinutes && o.status === 'CONFIRMED' ? (
							<AppText variant="small" color={colors.ink.muted}>
								{t('orders.prep', { minutes: o.prepMinutes })}
							</AppText>
						) : null}
					</View>

					{o.deliveryCode ? <NoScreenshots tag="delivery-code" /> : null}
					{o.deliveryCode ? (
						<Card style={styles.code}>
							<AppText variant="label" center>
								{t('orders.deliveryCode')}
							</AppText>
							<AppText
								testID="delivery-code"
								variant="title"
								center
								color={colors.brand[700]}
								style={styles.codeText}>
								{o.deliveryCode}
							</AppText>
							<AppText variant="small" center color={colors.ink.muted}>
								{t('orders.deliveryCodeHelp')}
							</AppText>
						</Card>
					) : null}

					{o.delivery ? (
						<Card style={styles.gap}>
							<AppText variant="label">{t(`deliveryStatus.${o.delivery.status}`)}</AppText>
							{o.delivery.rider ? (
								<>
									<AppText weight="semibold">
										{`${o.delivery.rider.name} · ${t(`vehicle.${o.delivery.rider.vehicleClass}`)} · ${o.delivery.rider.vehicleNumber ?? ''}`}
									</AppText>
									<AppText variant="small" color={colors.status.done.fg}>
										{`✓ ${t('riderCard.verified')} · ${
											o.delivery.rider.ratingCount
												? t('riderCard.rating', {
														rating: o.delivery.rider.ratingAvg.toFixed(1),
														count: o.delivery.rider.ratingCount,
													})
												: t('riderCard.newRider')
										}`}
									</AppText>
									{o.delivery.rider.phone ? (
										<Button
											kind="secondary"
											icon="call"
											title={t('riderCard.call')}
											onPress={() => void Linking.openURL(`tel:${o.delivery?.rider?.phone}`)}
										/>
									) : null}
								</>
							) : null}
							{o.delivery.shopPoint && o.delivery.dropPoint ? (
								<LiveMap
									shop={o.delivery.shopPoint}
									drop={o.delivery.dropPoint}
									rider={o.delivery.riderLocation}
								/>
							) : null}
						</Card>
					) : (
						<AppText color={colors.ink.muted}>
							{o.fulfilment === 'SHOP_DELIVERY' ? t('orders.shopDelivers') : t('orders.riderLater')}
						</AppText>
					)}

					<Card style={styles.gap}>
						<AppText weight="semibold">{name(o.shop)}</AppText>
						{o.items.map((i) => (
							<View key={i.productId} style={styles.row}>
								<AppText style={styles.flex}>{`${i.quantity} × ${i.name}`}</AppText>
								<AppText>{formatPKR(i.lineTotalPaisa)}</AppText>
							</View>
						))}
						<View style={styles.divider} />
						<MoneyRow label={t('checkout.subtotal')} paisa={o.itemsSubtotalPaisa} />
						<MoneyRow label={t('orders.deliveryFee')} paisa={o.deliveryFeePaisa} />
						{o.serviceFeePaisa > 0 ? (
							<MoneyRow label={t('checkout.service')} paisa={o.serviceFeePaisa} />
						) : null}
						<MoneyRow label={t('orders.total')} paisa={o.totalPaisa} strong />
						<AppText variant="small" color={colors.ink.muted}>
							{t('orders.payNote')}
						</AppText>
					</Card>

					{o.note ? (
						<Card>
							<AppText variant="label">{t('orders.note')}</AppText>
							<AppText>{o.note}</AppText>
						</Card>
					) : null}

					{['DELIVERED', 'COMPLETED', 'DISPUTED'].includes(o.status) ? (
						<AfterSales orderId={o.id} />
					) : null}

					<Card style={styles.gap}>
						<AppText variant="label">{t('orders.history')}</AppText>
						<Timeline events={o.timeline} />
					</Card>

					{o.shop.phone && ACTIVE.has(o.status) ? (
						<CallButton phone={o.shop.phone} label={t('orders.callShop')} />
					) : null}
					{o.canCancel ? (
						<Button
							kind="danger"
							icon="close-circle"
							title={t('orders.cancel')}
							onPress={() => setCancelling(true)}
						/>
					) : null}
					{!ACTIVE.has(o.status) ? (
						<Button
							kind="secondary"
							icon="storefront"
							title={t('orders.reorder')}
							onPress={() =>
								router.push({ pathname: '/browse/shop/[id]', params: { id: o.shop.id } })
							}
						/>
					) : null}

					<BottomSheet
						visible={cancelling}
						onClose={() => setCancelling(false)}
						title={t('orders.cancelTitle')}>
						{cancel.isError ? (
							<Notice tone="problem">{errorMessage(t, cancel.error)}</Notice>
						) : null}
						{BUYER_CANCEL_REASONS.map((r) => (
							<Button
								key={r}
								kind="secondary"
								title={t(`orders.cancelReasons.${r}`)}
								loading={cancel.isPending && cancel.variables === r}
								disabled={cancel.isPending}
								onPress={() => cancel.mutate(r)}
							/>
						))}
					</BottomSheet>
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	divider: { height: 1, backgroundColor: colors.surface.line, marginVertical: space[1] },
	code: { gap: space[2], borderWidth: 2, borderColor: colors.brand[500], borderRadius: radius.lg },
	codeText: { fontSize: 40, lineHeight: 52, letterSpacing: 8 },
});
