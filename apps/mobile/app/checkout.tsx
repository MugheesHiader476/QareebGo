/**
 * Checkout (docs/plan/10 §3.2, 08 §1): the server prices the basket (quote), the buyer checks
 * the total and places the order — cash on delivery. One Idempotency-Key per attempt, reused on
 * retries, so a double tap or a lost reply never creates two orders.
 */
import { type QuoteResponse, formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { MoneyRow, useLocalName } from '@/components/market';
import { AppText, Button, Card, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { invalidateOrder } from '@/realtime';
import { useBasket } from '@/state/basket';
import { colors, space } from '@/theme';

const QUOTE_ERRORS = new Set([
	'QUOTE_EXPIRED',
	'QUOTE_CHANGED',
	'ORDER_NOT_ALLOWED',
	'OUT_OF_STOCK',
]);

export default function CheckoutScreen() {
	const { t, lang } = useLang();
	const name = useLocalName();
	const { address } = useDeliveryAddress();
	const shop = useBasket((s) => s.shop);
	const lines = useBasket((s) => s.lines);
	const clear = useBasket((s) => s.clear);
	const [note, setNote] = useState('');
	const idempotencyKey = useRef(Crypto.randomUUID());

	const items = lines.map((l) => ({ productId: l.productId, quantity: l.quantity }));
	const quote = useQuery({
		queryKey: ['quote', shop?.id, address?.id, items],
		queryFn: () => api.orders.quote({ shopId: shop!.id, items, addressId: address!.id }),
		enabled: Boolean(shop && address && items.length),
		staleTime: 0,
		gcTime: 0,
	});

	const place = useMutation({
		mutationFn: (q: QuoteResponse) =>
			api.orders.place(
				{ quoteId: q.quoteId, paymentMethod: 'COD', ...(note.trim() ? { note: note.trim() } : {}) },
				idempotencyKey.current,
			),
		onSuccess: (order) => {
			clear();
			invalidateOrder(order.id);
			router.replace({ pathname: '/order/[id]', params: { id: order.id, placed: '1' } });
		},
		onError: (error: { code?: string }) => {
			// The basket or prices moved: get a fresh quote and use a new key for the new attempt.
			if (error.code && QUOTE_ERRORS.has(error.code)) {
				idempotencyKey.current = Crypto.randomUUID();
				void quote.refetch();
			}
		},
	});

	const q = quote.data;
	return (
		<Screen>
			<Header title={t('checkout.title')} onBack={() => router.back()} />
			{shop ? (
				<AppText color={colors.ink.muted}>{t('basket.fromShop', { shop: name(shop) })}</AppText>
			) : null}

			<Card style={styles.gap}>
				<AppText variant="label">{t('checkout.deliverTo')}</AppText>
				<AppText>
					{address
						? `${address.landmarkText} · ${lang === 'ur' ? address.districtNameUr : address.districtNameEn}`
						: '—'}
				</AppText>
				<Button
					compact
					kind="secondary"
					icon="location"
					title={t('checkout.change')}
					onPress={() => router.push('/onboarding/location')}
				/>
			</Card>

			{quote.isPending ? (
				<View style={styles.row}>
					<ActivityIndicator color={colors.brand[600]} />
					<AppText color={colors.ink.muted}>{t('checkout.checking')}</AppText>
				</View>
			) : null}
			{quote.isError ? <Notice tone="problem">{errorMessage(t, quote.error)}</Notice> : null}

			{q ? (
				<>
					<Card style={styles.gap}>
						{q.lines.map((l) => (
							<View key={l.productId} style={styles.row}>
								<AppText
									style={styles.flex}
									numberOfLines={2}
									color={l.available ? colors.ink.DEFAULT : colors.status.problem.fg}>
									{`${l.quantity} × ${name(l)}`}
									{!l.available
										? `  (${l.maxQuantity ? t('checkout.onlyLeft', { count: l.maxQuantity }) : t('checkout.unavailable')})`
										: ''}
								</AppText>
								<AppText weight="semibold">{formatPKR(l.lineTotalPaisa)}</AppText>
							</View>
						))}
						<View style={styles.divider} />
						<MoneyRow label={t('checkout.subtotal')} paisa={q.itemsSubtotalPaisa} />
						<MoneyRow
							label={t('checkout.delivery', {
								vehicle: t(`vehicle.${q.vehicleClass}`),
								distance: formatDistance(q.distanceM),
							})}
							paisa={q.deliveryFeePaisa}
						/>
						{q.serviceFeePaisa > 0 ? (
							<MoneyRow label={t('checkout.service')} paisa={q.serviceFeePaisa} />
						) : null}
						<MoneyRow label={t('checkout.total')} paisa={q.totalPaisa} strong />
						<AppText variant="small" color={colors.ink.muted}>
							{t('checkout.eta', { minutes: q.etaMinutes })}
						</AppText>
					</Card>

					{q.problems.map((p) => (
						<Notice key={p} tone="problem">
							{t(`checkout.problems.${p}`, { amount: formatPKR(q.minOrderPaisa) })}
						</Notice>
					))}
					{q.problems.includes('ITEMS_UNAVAILABLE') ? (
						<Button
							kind="secondary"
							icon="basket"
							title={t('checkout.fixBasket')}
							onPress={() => router.back()}
						/>
					) : null}

					<Notice tone="info">{t('checkout.cod')}</Notice>
					<TextField
						label={t('checkout.note')}
						placeholder={t('checkout.notePlaceholder')}
						value={note}
						onChangeText={setNote}
						maxLength={300}
						multiline
					/>
					{place.isError ? <Notice tone="problem">{errorMessage(t, place.error)}</Notice> : null}
					<Button
						testID="place-order"
						icon="checkmark-circle"
						title={t('checkout.place', { total: formatPKR(q.totalPaisa) })}
						disabled={!q.canOrder || quote.isFetching}
						loading={place.isPending}
						onPress={() => place.mutate(q)}
					/>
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
});
