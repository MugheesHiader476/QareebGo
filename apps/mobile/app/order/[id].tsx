/**
 * Buyer order tracking (docs/plan/10 §3.2): status, delivery code (only once the parcel can be
 * handed over), items and total, step history, cancel while the shop has not started, call shop.
 * Rider delivery (M4): rider card once assigned; live map with the rider only after pickup.
 * Updates live (socket hint → refetch) and every 15–30 s as a fallback.
 */
import {
	BUYER_CANCEL_REASONS,
	explainOrderEnd,
	formatPKR,
	localize,
	ORDER_END_OWES_NOTHING,
} from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AfterSales } from '@/buyer/after-sales';
import { ChatButton } from '@/components/chat-button';
import { LiveMap } from '@/components/map';
import { NoScreenshots } from '@/components/no-screenshots';
import {
	CallButton,
	MoneyRow,
	OrderProgress,
	StatusPill,
	Timeline,
	useLocalName,
} from '@/components/market';
import {
	AppText,
	Avatar,
	BottomSheet,
	Button,
	Card,
	Divider,
	Header,
	IconButton,
	Notice,
	Screen,
	Skeleton,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { colors, radius, space } from '@/theme';
import { useDataSaver } from '@/state/data-saver';

const ACTIVE = new Set(['PLACED', 'CONFIRMED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']);

export default function OrderScreen() {
	const { t, lang } = useLang();
	const name = useLocalName();
	const queryClient = useQueryClient();
	const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
	const [cancelling, setCancelling] = useState(false);
	// Save data (D-107): no map tiles until the parcel is on its way, unless asked.
	const saveData = useDataSaver((st) => st.on);
	const [showMap, setShowMap] = useState(false);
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
	// Every way an order can end badly has one plain sentence (D-101).
	const ended = o ? explainOrderEnd(o) : null;

	return (
		<Screen>
			<Header
				title={o ? t('orders.order', { orderNo: o.orderNo }) : ''}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/buyer/orders'))}
			/>
			{order.isPending ? <Skeleton rows={3} height={110} /> : null}
			{order.isError ? <Notice tone="problem">{errorMessage(t, order.error)}</Notice> : null}
			{o ? (
				<>
					{placed && o.status === 'PLACED' ? (
						<Notice tone="success">
							{`${t('orders.placedTitle')} ${t('orders.placedBody', { shop: name(o.shop) })}`}
						</Notice>
					) : null}
					{/* One status headline: what is happening and what comes next (no competing labels). */}
					<Card style={styles.statusCard}>
						{ACTIVE.has(o.status) ? (
							<View style={styles.headline}>
								<AppText variant="section" color={colors.brand[700]}>
									{t(`orders.headline.${o.status}`)}
								</AppText>
								<AppText color={colors.ink.muted}>{t(`orders.next.${o.status}`)}</AppText>
							</View>
						) : (
							<View style={styles.headline}>
								<StatusPill status={o.status} />
								{ended ? (
									<>
										<AppText color={colors.ink.DEFAULT}>{localize(ended.text, lang)}</AppText>
										{ended.owesNothing ? (
											<AppText variant="small" color={colors.ink.muted}>
												{localize(ORDER_END_OWES_NOTHING, lang)}
											</AppText>
										) : null}
									</>
								) : null}
							</View>
						)}
						<OrderProgress status={o.status} />
						{o.prepMinutes && o.status === 'CONFIRMED' ? (
							<AppText variant="small" color={colors.ink.muted}>
								{t('orders.prep', { minutes: o.prepMinutes })}
							</AppText>
						) : null}
						{!o.delivery && ACTIVE.has(o.status) ? (
							<AppText variant="small" color={colors.ink.muted}>
								{o.fulfilment === 'SHOP_DELIVERY'
									? t('orders.shopDelivers')
									: t('orders.riderLater')}
							</AppText>
						) : null}
					</Card>

					{o.deliveryCode ? <NoScreenshots tag="delivery-code" /> : null}
					{o.deliveryCode ? (
						<View style={styles.code}>
							<View style={styles.row}>
								<Ionicons name="key-outline" size={18} color={colors.ink.inverse} />
								<AppText weight="bold" color={colors.ink.inverse}>
									{t('orders.deliveryCode')}
								</AppText>
							</View>
							<View
								style={styles.digits}
								testID="delivery-code"
								accessibilityLabel={o.deliveryCode}>
								{o.deliveryCode.split('').map((d, i) => (
									<View key={i} style={styles.digit}>
										<AppText
											variant="title"
											center
											color={colors.ink.strong}
											style={styles.digitText}>
											{d}
										</AppText>
									</View>
								))}
							</View>
							<AppText variant="small" color={colors.deep.muted}>
								{t('orders.deliveryCodeHelp')}
							</AppText>
						</View>
					) : null}

					{o.delivery ? (
						<Card style={styles.gap}>
							<AppText variant="small" weight="semibold" color={colors.ink.muted}>
								{t(`deliveryStatus.${o.delivery.status}`)}
							</AppText>
							{o.delivery.rider ? (
								<View style={styles.row}>
									<Avatar name={o.delivery.rider.name} size={48} />
									<View style={styles.flex}>
										<AppText weight="bold" color={colors.ink.strong}>
											{o.delivery.rider.name}
										</AppText>
										<AppText variant="small" color={colors.ink.muted} numberOfLines={1}>
											{[
												t(`vehicle.${o.delivery.rider.vehicleClass}`),
												o.delivery.rider.vehicleNumber,
											]
												.filter(Boolean)
												.join(' · ')}
										</AppText>
										<View style={styles.verified}>
											<Ionicons name="shield-checkmark" size={13} color={colors.status.done.fg} />
											<AppText variant="small" color={colors.status.done.fg}>
												{`${t('riderCard.verified')} · ${
													o.delivery.rider.ratingCount
														? t('riderCard.rating', {
																rating: o.delivery.rider.ratingAvg.toFixed(1),
																count: o.delivery.rider.ratingCount,
															})
														: t('riderCard.newRider')
												}`}
											</AppText>
										</View>
									</View>
									{o.delivery.rider.phone ? (
										<IconButton
											icon="call"
											label={t('riderCard.call')}
											color={colors.brand[600]}
											onPress={() => void Linking.openURL(`tel:${o.delivery?.rider?.phone}`)}
										/>
									) : null}
								</View>
							) : null}
							{o.delivery.shopPoint &&
							o.delivery.dropPoint &&
							saveData &&
							!showMap &&
							o.status !== 'OUT_FOR_DELIVERY' ? (
								<Button
									kind="secondary"
									compact
									icon="map-outline"
									title={t('orders.showMap')}
									onPress={() => setShowMap(true)}
								/>
							) : o.delivery.shopPoint && o.delivery.dropPoint ? (
								<LiveMap
									shop={o.delivery.shopPoint}
									drop={o.delivery.dropPoint}
									rider={o.delivery.riderLocation}
								/>
							) : null}
						</Card>
					) : null}

					<ChatButton orderId={o.id} as="buyer" unread={o.chatUnread ?? 0} />
					<Card style={styles.gap}>
						<View style={styles.row}>
							<Avatar name={name(o.shop)} size={36} />
							<AppText weight="bold" color={colors.ink.strong} style={styles.flex}>
								{name(o.shop)}
							</AppText>
						</View>
						{o.items.map((i) => (
							<View key={i.productId} style={styles.row}>
								<AppText style={styles.flex} color={colors.ink.DEFAULT}>
									{`${i.quantity} × ${i.name}`}
								</AppText>
								<AppText color={colors.ink.strong}>{formatPKR(i.lineTotalPaisa)}</AppText>
							</View>
						))}
						<Divider />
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
						<AppText variant="heading" color={colors.ink.strong}>
							{t('orders.history')}
						</AppText>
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
	statusCard: { gap: space[3] },
	headline: { gap: space[1] },
	verified: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
	code: {
		gap: space[3],
		padding: space[4],
		borderRadius: 16,
		backgroundColor: colors.deep.DEFAULT,
	},
	digits: { flexDirection: 'row', gap: space[2], direction: 'ltr' },
	digit: {
		flex: 1,
		height: 64,
		borderRadius: radius.control,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.DEFAULT,
	},
	digitText: { fontSize: 32, lineHeight: 40 },
});
