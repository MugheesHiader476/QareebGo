/**
 * Shop → Shop settings (D-056): pause switch, holiday (D-098), working hours per weekday (the shop opens and
 * closes for orders by itself — Pakistan time), who delivers, minimum order, delivery distance.
 */
import { type ShopView, pakistanDate, toPaisa, toRupees } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { api } from '@/api';
import { formatDay, OpenBadge } from '@/components/market';
import { AppText, Button, Card, Chip, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { HolidayCard } from '@/shop/holiday-card';
import { SHOP_QUERY } from '@/shop/queries';
import { colors, radius, space, touch } from '@/theme';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Monday first, the way shopkeepers think of the week (weekday numbers: 0 = Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const MODES = ['PLATFORM', 'SELF', 'BOTH'] as const;

type Day = { weekday: number; opensAt: string; closesAt: string; closed: boolean };

/**
 * Draft rows that say what the server does (packages/shared isShopOpenAt): with a saved
 * schedule, a day that has no row is closed; with no schedule at all the shop takes orders any
 * time (shown as a note, and the rows start as a suggested 09:00–21:00 to save).
 */
const toDays = (shop: ShopView): Day[] =>
	WEEK.map((weekday) => {
		const h = shop.hours.find((x) => x.weekday === weekday);
		return {
			weekday,
			opensAt: h?.opensAt ?? '09:00',
			closesAt: h?.closesAt ?? '21:00',
			closed: h ? h.closed : shop.hours.length > 0,
		};
	});

/** Same rule as packages/shared dayCovers: equal times = open all day; earlier close = past midnight. */
const overnight = (d: Day) => d.closesAt < d.opensAt;
const allDay = (d: Day) => d.closesAt === d.opensAt;

export default function ShopSettingsScreen() {
	const { t, lang } = useLang();
	const queryClient = useQueryClient();
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	const s = shop.data?.shop ?? null;
	const [days, setDays] = useState<Day[]>([]);
	const [mode, setMode] = useState<(typeof MODES)[number]>('BOTH');
	const [minOrder, setMinOrder] = useState('0');
	const [maxKm, setMaxKm] = useState('5');
	const [saved, setSaved] = useState(false);
	const [editing, setEditing] = useState<number | null>(null);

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
				<Header title={t('shopSettings.title')} />
				{shop.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
				{shop.isError ? <Notice tone="problem">{errorMessage(t, shop.error)}</Notice> : null}
			</Screen>
		);
	}

	return (
		<Screen>
			<Header title={t('shopSettings.title')} subtitle={s.name} />

			{/* Taking orders: the real switch, the real state, and what pausing does. */}
			<Card style={styles.gap}>
				<View style={styles.row}>
					<View style={styles.flex}>
						<AppText variant="heading" color={colors.ink.strong}>
							{s.isOpen ? t('shopSettings.openNow') : t('shopSettings.pausedNow')}
						</AppText>
					</View>
					{update.isPending && update.variables?.isOpen !== undefined ? (
						<ActivityIndicator color={colors.brand[600]} />
					) : (
						<Switch
							testID="open-switch"
							accessibilityLabel={t('shopSettings.openNow')}
							value={s.isOpen}
							disabled={update.isPending}
							trackColor={{ true: colors.brand[600], false: colors.surface.control }}
							thumbColor={colors.surface.DEFAULT}
							onValueChange={(isOpen) => update.mutate({ isOpen })}
						/>
					)}
				</View>
				<OpenBadge open={s.isOpenNow} />
				<AppText variant="small" color={colors.ink.muted}>
					{t('shopSettings.pauseHelp')}
				</AppText>
			</Card>

			<Card style={styles.gap}>
				<View style={styles.row}>
					<View style={styles.flex}>
						<AppText variant="heading" color={colors.ink.strong}>
							{t('shopSettings.autoAccept.title')}
						</AppText>
					</View>
					{update.isPending && update.variables?.autoAccept !== undefined ? (
						<ActivityIndicator color={colors.brand[600]} />
					) : (
						<Switch
							testID="auto-accept-switch"
							accessibilityLabel={t('shopSettings.autoAccept.title')}
							value={s.autoAccept}
							disabled={update.isPending || (!s.autoAccept && !s.autoAcceptCheck.allowed)}
							trackColor={{ true: colors.brand[600], false: colors.surface.control }}
							thumbColor={colors.surface.DEFAULT}
							onValueChange={(autoAccept) => update.mutate({ autoAccept })}
						/>
					)}
				</View>
				<AppText variant="small" color={colors.ink.muted}>
					{s.autoAccept || s.autoAcceptCheck.allowed
						? t('shopSettings.autoAccept.help')
						: s.autoAcceptCheck.staffBlockedUntil
							? t('shopSettings.autoAccept.staffOff', {
									date: formatDay(
										pakistanDate(new Date(s.autoAcceptCheck.staffBlockedUntil)),
										lang,
									),
								})
							: t('shopSettings.autoAccept.locked', {
									min: s.autoAcceptCheck.minDelivered,
									rate: s.autoAcceptCheck.minAcceptanceBps / 100,
								})}
				</AppText>
				<AppText variant="small" color={colors.ink.muted}>
					{t('shopSettings.autoAccept.progress', {
						delivered: s.autoAcceptCheck.deliveredCount,
						rate:
							s.autoAcceptCheck.acceptanceRateBps === null
								? t('shopSettings.autoAccept.noRate')
								: `${Math.floor(s.autoAcceptCheck.acceptanceRateBps / 100)} %`,
					})}
				</AppText>
			</Card>

			<HolidayCard
				shop={s}
				saving={update.isPending && update.variables?.holiday !== undefined}
				onSave={(body) => update.mutate(body)}
			/>

			<View style={styles.gap}>
				<View style={styles.sectionHead}>
					<AppText variant="section" color={colors.ink.strong}>
						{t('shopSettings.hours')}
					</AppText>
					<AppText variant="small" color={colors.ink.muted}>
						{t('shopSettings.hoursHelp')}
					</AppText>
				</View>
				{s.hours.length === 0 ? <Notice tone="info">{t('shopSettings.noSchedule')}</Notice> : null}
				<View style={styles.group}>
					{days.map((d, i) => {
						const dayName = t(`shopSettings.days.d${d.weekday}`);
						const invalid = !d.closed && (!TIME.test(d.opensAt) || !TIME.test(d.closesAt));
						const open = editing === d.weekday || invalid;
						return (
							<View key={d.weekday} style={[styles.day, i > 0 && styles.dayLine]}>
								<View style={styles.row}>
									<Pressable
										accessibilityRole="button"
										accessibilityState={{ expanded: open, disabled: d.closed }}
										accessibilityHint={t('shopSettings.editHours')}
										disabled={d.closed}
										onPress={() => setEditing(open ? null : d.weekday)}
										style={({ pressed }) => [styles.dayMain, pressed && styles.pressed]}>
										<AppText weight="semibold" color={colors.ink.strong}>
											{dayName}
										</AppText>
										<AppText
											variant="small"
											color={d.closed ? colors.status.problem.fg : colors.ink.muted}
											{...(d.closed ? {} : { style: styles.ltrText })}>
											{d.closed
												? t('shopSettings.closed')
												: allDay(d)
													? t('shopSettings.allDay')
													: `${d.opensAt} – ${d.closesAt}${overnight(d) ? ` (${t('shopSettings.overnight')})` : ''}`}
										</AppText>
									</Pressable>
									{!d.closed ? (
										<Ionicons
											name={open ? 'chevron-up' : 'create-outline'}
											size={20}
											color={colors.brand[700]}
										/>
									) : null}
									<Switch
										accessibilityLabel={t('shopSettings.openOn', { day: dayName })}
										value={!d.closed}
										trackColor={{ true: colors.brand[600], false: colors.surface.control }}
										thumbColor={colors.surface.DEFAULT}
										onValueChange={(on) => setDay(d.weekday, { closed: !on })}
									/>
								</View>
								{open && !d.closed ? (
									<View style={[styles.row, styles.ltr, styles.times]}>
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
						);
					})}
				</View>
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
			</View>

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
	sectionHead: { gap: 2, marginTop: space[2] },
	group: {
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
		paddingHorizontal: space[4],
	},
	day: { gap: space[2], paddingVertical: space[1] },
	dayLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.surface.lineStrong },
	dayMain: { flex: 1, minHeight: touch.primary, justifyContent: 'center', borderRadius: radius.md },
	pressed: { backgroundColor: colors.surface.tint },
	ltrText: { writingDirection: 'ltr' },
	times: { paddingBottom: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
