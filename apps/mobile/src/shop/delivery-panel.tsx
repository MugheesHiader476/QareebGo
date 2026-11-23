/**
 * Rider delivery on the shop's order screen (docs/plan/10 §3.3, 08 §3, §6):
 *  - "Request rider" sheet: parcel size, packages, fragile, optional extra for the rider, and how
 *    the buyer pays (directly to the shop, or the rider collects cash — owner decision D-067).
 *  - Searching → rider found (card, call, big PICKUP CODE, live map) → or "no rider": search
 *    again with an extra, stop searching, or deliver yourself. Return code when it comes back.
 */
import {
	formatPKR,
	type RequestRiderBody,
	type ShopOrderView,
	type SizeClass,
} from '@qareebgo/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { LiveMap } from '@/components/map';
import { NoScreenshots } from '@/components/no-screenshots';
import { AppText, BottomSheet, Button, Card, Chip, Notice, Stepper } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

const SIZES: SizeClass[] = ['S', 'M', 'L', 'XL'];
const BONUSES = [0, 5_000, 10_000, 20_000];
const RIDER_ON_WAY = ['ASSIGNED', 'AT_PICKUP', 'PICKED_UP', 'AT_DROP', 'RETURNING'];

export function DeliveryPanel({
	order: o,
	onChange,
}: {
	order: ShopOrderView;
	onChange: (next: ShopOrderView) => void;
}) {
	const { t } = useLang();
	const [open, setOpen] = useState(false);
	const [size, setSize] = useState<SizeClass>(o.parcel.sizeClass);
	const [packages, setPackages] = useState(1);
	const [fragile, setFragile] = useState(false);
	const [bonus, setBonus] = useState(0);
	const [riderCollects, setRiderCollects] = useState(false);
	const d = o.delivery;

	const request = useMutation({
		mutationFn: (body: RequestRiderBody) => api.shopOrders.requestRider(o.id, body),
		onSuccess: (next) => {
			onChange(next);
			setOpen(false);
		},
	});
	const retry = useMutation({
		mutationFn: (extra: number) => api.shopOrders.retryDispatch(o.id, extra),
		onSuccess: onChange,
	});
	const stop = useMutation({
		mutationFn: () => api.shopOrders.cancelDispatch(o.id),
		onSuccess: onChange,
	});
	const queryClient = useQueryClient();
	// M5: the rider brings cash collected from the buyer back to the shop; the shop confirms it.
	const cashBack = useMutation({
		mutationFn: () => api.money.riderCashReturned(o.id),
		onSuccess: async () => {
			onChange(await api.shopOrders.get(o.id));
			void queryClient.invalidateQueries({ queryKey: ['shop-money'] });
		},
	});
	const error = request.error ?? retry.error ?? stop.error;

	return (
		<>
			{o.actions.includes('request_rider') ? (
				<Button
					testID="request-rider"
					icon="bicycle"
					title={t('shopDelivery.requestRider')}
					onPress={() => {
						request.reset();
						setOpen(true);
					}}
				/>
			) : null}

			{d && d.status !== 'CANCELLED' ? (
				<Card style={styles.gap}>
					<AppText variant="heading">{t(`deliveryStatus.${d.status}`)}</AppText>
					{error ? <Notice tone="problem">{errorMessage(t, error)}</Notice> : null}

					{d.status === 'SEARCHING' ? (
						<>
							<AppText color={colors.ink.muted}>{t('shopDelivery.searchingBody')}</AppText>
							<Button
								kind="secondary"
								icon="stop-circle"
								title={t('shopDelivery.stopSearch')}
								loading={stop.isPending}
								onPress={() => stop.mutate()}
							/>
						</>
					) : null}

					{d.status === 'NO_RIDER_FOUND' ? (
						<>
							<AppText color={colors.ink.muted}>{t('shopDelivery.noRiderBody')}</AppText>
							<Button
								icon="refresh"
								title={t('shopDelivery.retry')}
								loading={retry.isPending && retry.variables === 0}
								disabled={retry.isPending}
								onPress={() => retry.mutate(0)}
							/>
							<Button
								kind="secondary"
								icon="add-circle"
								title={t('shopDelivery.retryWithBonus', { amount: formatPKR(5_000) })}
								loading={retry.isPending && retry.variables === 5_000}
								disabled={retry.isPending}
								onPress={() => retry.mutate(5_000)}
							/>
						</>
					) : null}

					{d.rider ? (
						<View style={styles.gap}>
							<AppText weight="semibold">{`${d.rider.name} · ${t(`vehicle.${d.rider.vehicleClass}`)} · ${d.rider.vehicleNumber ?? ''}`}</AppText>
							<AppText variant="small" color={colors.status.done.fg}>
								{`✓ ${t('riderCard.verified')}`}
							</AppText>
							{d.rider.phone ? (
								<Button
									kind="secondary"
									icon="call"
									title={t('riderCard.call')}
									onPress={() => void Linking.openURL(`tel:${d.rider?.phone}`)}
								/>
							) : null}
						</View>
					) : null}

					{d.pickupCode ? (
						<CodeBox
							label={t('shopDelivery.pickupCode')}
							code={d.pickupCode}
							help={t('shopDelivery.pickupCodeHelp')}
						/>
					) : null}
					{d.pickupCode && o.status === 'CONFIRMED' ? (
						<Notice tone="info">{t('shopDelivery.packFirst')}</Notice>
					) : null}
					{d.returnCode ? (
						<CodeBox
							label={t('shopDelivery.returnCode')}
							code={d.returnCode}
							help={t('shopDelivery.returnCodeHelp')}
						/>
					) : null}

					{RIDER_ON_WAY.includes(d.status) ? (
						<LiveMap shop={d.shopPoint} drop={d.dropPoint} rider={d.riderLocation} height={200} />
					) : null}

					<AppText variant="small" color={colors.ink.muted}>
						{t('shopDelivery.riderFee', { fee: formatPKR(d.riderFeePaisa) })}
					</AppText>
					{d.cashToCollectPaisa > 0 ? (
						<AppText variant="small" color={colors.ink.muted}>
							{t('shopDelivery.collectFromBuyer', { amount: formatPKR(d.cashToCollectPaisa) })}
						</AppText>
					) : null}
					{d.cashToReturn ? (
						<>
							{cashBack.isError ? (
								<Notice tone="problem">{errorMessage(t, cashBack.error)}</Notice>
							) : null}
							<Button
								testID="rider-cash-returned"
								kind="secondary"
								icon="cash"
								title={t('money.cashReturned')}
								loading={cashBack.isPending}
								onPress={() => cashBack.mutate()}
							/>
						</>
					) : null}
				</Card>
			) : null}

			<BottomSheet
				visible={open}
				onClose={() => setOpen(false)}
				title={t('shopDelivery.requestTitle')}>
				<AppText variant="label">{t('shopDelivery.size')}</AppText>
				<View style={styles.chips}>
					{SIZES.map((s) => (
						<Chip
							key={s}
							label={t(`shopDelivery.sizes.${s}`)}
							selected={size === s}
							onPress={() => setSize(s)}
						/>
					))}
				</View>
				<View style={styles.row}>
					<AppText style={styles.flex}>{t('shopDelivery.packages')}</AppText>
					<Stepper value={packages} onChange={(n) => setPackages(Math.max(1, n))} max={20} />
				</View>
				<Chip
					icon={fragile ? 'checkbox' : 'square-outline'}
					selected={fragile}
					label={t('shopDelivery.fragile')}
					onPress={() => setFragile(!fragile)}
				/>
				<AppText variant="label">{t('shopDelivery.bonus')}</AppText>
				<View style={styles.chips}>
					{BONUSES.map((b) => (
						<Chip
							key={b}
							label={b ? formatPKR(b) : t('shopDelivery.bonusNone')}
							selected={bonus === b}
							onPress={() => setBonus(b)}
						/>
					))}
				</View>
				<AppText variant="label">{t('shopDelivery.payment')}</AppText>
				<Chip
					selected={!riderCollects}
					label={t('shopDelivery.payShop')}
					onPress={() => setRiderCollects(false)}
				/>
				<Chip
					selected={riderCollects}
					label={t('shopDelivery.payRider', { total: formatPKR(o.totalPaisa) })}
					onPress={() => setRiderCollects(true)}
				/>
				{riderCollects ? (
					<AppText variant="small" color={colors.ink.muted}>
						{t('shopDelivery.payRiderHelp')}
					</AppText>
				) : null}
				{request.isError ? <Notice tone="problem">{errorMessage(t, request.error)}</Notice> : null}
				<Button
					testID="send-request"
					icon="search"
					title={t('shopDelivery.send')}
					loading={request.isPending}
					onPress={() =>
						request.mutate({
							sizeClass: size,
							packagesCount: packages,
							isFragile: fragile,
							bumpPaisa: bonus,
							cashToCollectPaisa: riderCollects ? o.totalPaisa : 0,
						})
					}
				/>
			</BottomSheet>
		</>
	);
}

function CodeBox({ label, code, help }: { label: string; code: string; help: string }) {
	return (
		<View style={styles.code}>
			<NoScreenshots tag="shop-code" />
			<AppText variant="label" center>
				{label}
			</AppText>
			<AppText variant="title" center color={colors.brand[600]} style={styles.codeText}>
				{code}
			</AppText>
			<AppText variant="small" center color={colors.ink.muted}>
				{help}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[2] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	code: {
		gap: space[1],
		borderWidth: 2,
		borderColor: colors.brand[600],
		borderRadius: radius.lg,
		padding: space[3],
	},
	codeText: { fontSize: 40, lineHeight: 52, letterSpacing: 8 },
});
