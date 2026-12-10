/**
 * Checkout (docs/plan/10 §3.2, 08 §1): the server prices the basket (quote), the buyer checks
 * the total and places the order — cash on delivery. One Idempotency-Key per attempt, reused on
 * retries, so a double tap or a lost reply never creates two orders.
 */
import { type QuoteResponse, formatPKR } from '@qareebgo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatDistance, useDeliveryAddress } from '@/buyer/point';
import { MoneyRow, useLocalName } from '@/components/market';
import {
	ActionBar,
	AppText,
	Button,
	Card,
	Divider,
	Header,
	Notice,
	Screen,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { invalidateOrder } from '@/realtime';
import { useBasket } from '@/state/basket';
import { colors, radius, space } from '@/theme';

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
		<View style={styles.flex}>
			<Screen>
				<Header
					title={t('checkout.title')}
					subtitle={shop ? t('basket.fromShop', { shop: name(shop) }) : undefined}
					onBack={() => router.back()}
				/>

				<Step n={1} title={t('checkout.deliverTo')}>
					<Pressable
						accessibilityRole="button"
						onPress={() => router.push('/onboarding/location')}
						style={styles.row}>
						<View style={styles.iconTile}>
							<Ionicons name="location" size={20} color={colors.brand[600]} />
						</View>
						<AppText style={styles.flex} color={colors.ink.strong} numberOfLines={2}>
							{address
								? `${address.landmarkText} · ${lang === 'ur' ? address.districtNameUr : address.districtNameEn}`
								: '—'}
						</AppText>
						<AppText variant="small" weight="bold" color={colors.brand[700]}>
							{t('checkout.change')}
						</AppText>
					</Pressable>
				</Step>

				{quote.isPending ? (
					<View style={styles.row}>
						<ActivityIndicator color={colors.brand[600]} />
						<AppText color={colors.ink.muted}>{t('checkout.checking')}</AppText>
					</View>
				) : null}
				{quote.isError ? <Notice tone="problem">{errorMessage(t, quote.error)}</Notice> : null}

				{q ? (
					<>
						<Step n={2} title={t('checkout.summary')}>
							{q.lines.map((l) => (
								<View key={l.productId} style={styles.row}>
									<View style={styles.qty}>
										<AppText variant="small" weight="bold" color={colors.ink.strong}>
											{`${l.quantity}×`}
										</AppText>
									</View>
									<AppText
										style={styles.flex}
										numberOfLines={2}
										color={l.available ? colors.ink.DEFAULT : colors.status.problem.fg}>
										{name(l)}
										{!l.available
											? `  (${l.maxQuantity ? t('checkout.onlyLeft', { count: l.maxQuantity }) : t('checkout.unavailable')})`
											: ''}
									</AppText>
									<AppText weight="semibold" color={colors.ink.strong}>
										{formatPKR(l.lineTotalPaisa)}
									</AppText>
								</View>
							))}
							<Divider />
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
							<Divider />
							<MoneyRow label={t('checkout.total')} paisa={q.totalPaisa} strong />
							<View style={styles.row}>
								<Ionicons name="time-outline" size={16} color={colors.ink.muted} />
								<AppText variant="small" color={colors.ink.muted}>
									{t('checkout.eta', { minutes: q.etaMinutes })}
								</AppText>
							</View>
						</Step>

						{q.problems.map((p) => (
							<Notice key={p} tone="problem">
								{t(`checkout.problems.${p}`, { amount: formatPKR(q.minOrderPaisa) })}
							</Notice>
						))}
						{q.problems.includes('ITEMS_UNAVAILABLE') ? (
							<Button
								kind="secondary"
								icon="bag-outline"
								title={t('checkout.fixBasket')}
								onPress={() => router.back()}
							/>
						) : null}

						<Step n={3} title={t('checkout.payment')}>
							<View style={[styles.row, styles.payment]}>
								<View style={styles.iconTile}>
									<Ionicons name="cash-outline" size={20} color={colors.brand[600]} />
								</View>
								<AppText style={styles.flex} color={colors.ink.DEFAULT}>
									{t('checkout.cod')}
								</AppText>
								<Ionicons name="radio-button-on" size={22} color={colors.brand[600]} />
							</View>
							<TextField
								label={t('checkout.note')}
								placeholder={t('checkout.notePlaceholder')}
								value={note}
								onChangeText={setNote}
								maxLength={300}
								multiline
							/>
						</Step>
						{place.isError ? <Notice tone="problem">{errorMessage(t, place.error)}</Notice> : null}
					</>
				) : null}
			</Screen>
			{q ? (
				<ActionBar>
					<View style={styles.flex}>
						<AppText variant="small" color={colors.ink.muted}>
							{t('checkout.total')}
						</AppText>
						<AppText variant="heading" color={colors.ink.strong}>
							{formatPKR(q.totalPaisa)}
						</AppText>
					</View>
					<View style={styles.placeButton}>
						<Button
							testID="place-order"
							icon="checkmark-circle"
							title={t('checkout.placeShort')}
							disabled={!q.canOrder || quote.isFetching}
							loading={place.isPending}
							onPress={() => place.mutate(q)}
						/>
					</View>
				</ActionBar>
			) : null}
		</View>
	);
}

/** One numbered checkout step: where it goes → what you get → how you pay. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
	return (
		<Card style={styles.step}>
			<View style={styles.row}>
				<View style={styles.stepNo}>
					<AppText variant="small" weight="bold" color={colors.ink.inverse}>
						{String(n)}
					</AppText>
				</View>
				<AppText variant="heading" color={colors.ink.strong}>
					{title}
				</AppText>
			</View>
			{children}
		</Card>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	step: { gap: space[3] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	stepNo: {
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.deep.DEFAULT,
	},
	iconTile: {
		width: 40,
		height: 40,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	qty: {
		minWidth: 32,
		height: 26,
		paddingHorizontal: 6,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	payment: {
		padding: space[3],
		borderRadius: radius.control,
		borderWidth: 1.5,
		borderColor: colors.brand[600],
		backgroundColor: colors.brand[50],
	},
	placeButton: { flex: 1.3 },
});
