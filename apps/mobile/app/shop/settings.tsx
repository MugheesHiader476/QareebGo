/**
 * Shop → Shop settings (D-056): pause switch, working hours per weekday (the shop opens and
 * closes for orders by itself — Pakistan time), who delivers, minimum order, delivery distance.
 */
import { type ShopView, toPaisa, toRupees } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';
import { api } from '@/api';
import { OpenBadge } from '@/components/market';
import { ModeBadge } from '@/components/mode';
import { AppText, Button, Card, Chip, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { SHOP_QUERY } from '@/shop/queries';
import { colors, space } from '@/theme';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Monday first, the way shopkeepers think of the week (weekday numbers: 0 = Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const MODES = ['PLATFORM', 'SELF', 'BOTH'] as const;

type Day = { weekday: number; opensAt: string; closesAt: string; closed: boolean };

const toDays = (shop: ShopView): Day[] =>
	WEEK.map((weekday) => {
		const h = shop.hours.find((x) => x.weekday === weekday);
		return {
			weekday,
			opensAt: h?.opensAt ?? '09:00',
			closesAt: h?.closesAt ?? '21:00',
			closed: h?.closed ?? false,
		};
	});

export default function ShopSettingsScreen() {
	const { t } = useLang();
	const queryClient = useQueryClient();
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	const s = shop.data?.shop ?? null;
	const [days, setDays] = useState<Day[]>([]);
	const [mode, setMode] = useState<(typeof MODES)[number]>('BOTH');
	const [minOrder, setMinOrder] = useState('0');
	const [maxKm, setMaxKm] = useState('5');
	const [saved, setSaved] = useState(false);

	useEffect(() => {
		if (!s) return;
		setDays(toDays(s));
		setMode(s.deliveryMode);
		setMinOrder(String(toRupees(s.minOrderPaisa)));
		setMaxKm(String(s.maxDeliveryKm));
	}, [s]);

	const update = useMutation({
		mutationFn: api.shopOrders.settings,
		onSuccess: (data) => {
			queryClient.setQueryData(SHOP_QUERY, data);
			setSaved(true);
		},
	});

	const badTime = days.some((d) => !d.closed && (!TIME.test(d.opensAt) || !TIME.test(d.closesAt)));
	const minRs = Number(minOrder);
	const km = Number(maxKm);
	const badNumber =
		!Number.isFinite(minRs) || minRs < 0 || !Number.isInteger(km) || km < 1 || km > 50;

	const setDay = (weekday: number, patch: Partial<Day>) => {
		setSaved(false);
		setDays((all) => all.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)));
	};

	const save = () =>
		update.mutate({
			hours: days.map((d) => ({
				weekday: d.weekday,
				opensAt: d.closed ? null : d.opensAt,
				closesAt: d.closed ? null : d.closesAt,
				closed: d.closed,
			})),
			deliveryMode: mode,
			minOrderPaisa: toPaisa(minRs),
			maxDeliveryKm: km,
		});

	if (!s) {
		return (
			<Screen>
				<ModeBadge mode="shop" />
				<Header title={t('shopSettings.title')} />
				{shop.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
				{shop.isError ? <Notice tone="problem">{errorMessage(t, shop.error)}</Notice> : null}
			</Screen>
		);
	}

	return (
		<Screen>
			<ModeBadge mode="shop" />
			<Header title={t('shopSettings.title')} subtitle={s.name} />

			<Card style={styles.gap}>
				<View style={styles.row}>
					<AppText variant="heading" style={styles.flex}>
						{s.isOpen ? t('shopSettings.openNow') : t('shopSettings.pausedNow')}
					</AppText>
					<Switch
						testID="open-switch"
						accessibilityLabel={s.isOpen ? t('shopSettings.pause') : t('shopSettings.resume')}
						value={s.isOpen}
						disabled={update.isPending}
						trackColor={{ true: colors.brand[500], false: colors.surface.lineStrong }}
						thumbColor={colors.surface.DEFAULT}
						onValueChange={(isOpen) => update.mutate({ isOpen })}
					/>
				</View>
				<OpenBadge open={s.isOpenNow} />
				<AppText variant="small" color={colors.ink.muted}>
					{t('shopSettings.pauseHelp')}
				</AppText>
			</Card>

			<Card style={styles.gap}>
				<AppText variant="heading">{t('shopSettings.hours')}</AppText>
				<AppText variant="small" color={colors.ink.muted}>
					{t('shopSettings.hoursHelp')}
				</AppText>
				{days.map((d) => (
					<View key={d.weekday} style={styles.day}>
						<View style={styles.row}>
							<AppText weight="semibold" style={styles.flex}>
								{t(`shopSettings.days.d${d.weekday}`)}
							</AppText>
							<Chip
								label={t('shopSettings.closed')}
								selected={d.closed}
								onPress={() => setDay(d.weekday, { closed: !d.closed })}
							/>
						</View>
						{!d.closed ? (
							<View style={[styles.row, styles.ltr]}>
								<View style={styles.flex}>
									<TextField
										label={t('shopSettings.opens')}
										value={d.opensAt}
										onChangeText={(v) => setDay(d.weekday, { opensAt: v.trim() })}
										keyboardType="numbers-and-punctuation"
										maxLength={5}
										error={TIME.test(d.opensAt) ? null : t('shopSettings.timeInvalid')}
									/>
								</View>
								<View style={styles.flex}>
									<TextField
										label={t('shopSettings.closes')}
										value={d.closesAt}
										onChangeText={(v) => setDay(d.weekday, { closesAt: v.trim() })}
										keyboardType="numbers-and-punctuation"
										maxLength={5}
										error={TIME.test(d.closesAt) ? null : t('shopSettings.timeInvalid')}
									/>
								</View>
							</View>
						) : null}
					</View>
				))}
				<Button
					compact
					kind="secondary"
					icon="copy"
					title={t('shopSettings.copyAll')}
					onPress={() => {
						const first = days[0];
						if (!first) return;
						setSaved(false);
						setDays(
							days.map((d) => ({
								...d,
								opensAt: first.opensAt,
								closesAt: first.closesAt,
								closed: first.closed,
							})),
						);
					}}
				/>
			</Card>

			<Card style={styles.gap}>
				<AppText variant="heading">{t('shopSettings.delivery')}</AppText>
				<View style={styles.chips}>
					{MODES.map((m) => (
						<Chip
							key={m}
							label={t(`shopSettings.deliveryModes.${m}`)}
							selected={mode === m}
							onPress={() => {
								setSaved(false);
								setMode(m);
							}}
						/>
					))}
				</View>
				<TextField
					label={t('shopSettings.minOrder')}
					value={minOrder}
					onChangeText={(v) => {
						setSaved(false);
						setMinOrder(v.replace(/[^\d]/g, ''));
					}}
					keyboardType="number-pad"
					maxLength={6}
				/>
				<TextField
					label={t('shopSettings.maxKm')}
					value={maxKm}
					onChangeText={(v) => {
						setSaved(false);
						setMaxKm(v.replace(/[^\d]/g, ''));
					}}
					keyboardType="number-pad"
					maxLength={2}
				/>
			</Card>

			{update.isError ? <Notice tone="problem">{errorMessage(t, update.error)}</Notice> : null}
			{saved ? <Notice tone="success">{t('shopSettings.saved')}</Notice> : null}
			<Button
				testID="save-settings"
				icon="save"
				title={t('common.save')}
				loading={update.isPending}
				disabled={badTime || badNumber}
				onPress={save}
			/>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	gap: { gap: space[3] },
	row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	ltr: { direction: 'ltr' },
	day: {
		gap: space[2],
		paddingVertical: space[2],
		borderBottomWidth: 1,
		borderBottomColor: colors.surface.line,
	},
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
