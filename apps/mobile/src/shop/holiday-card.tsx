/**
 * Shop settings → Holiday (D-098): pick the first closed day and how many days, add an optional
 * message for buyers. The shop is hidden on those Pakistan days and opens again by itself.
 * Chips instead of a calendar: fewer taps and nothing to type for most shopkeepers.
 */
import { type ShopSettingsBody, type ShopView, pakistanDate } from '@qareebgo/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatDay } from '@/components/market';
import { AppText, Button, Card, Chip, TextField } from '@/components/ui';
import { useLang } from '@/i18n';
import { colors, space } from '@/theme';

const DAY_MS = 86_400_000;
const LENGTHS = [1, 2, 3, 5, 7, 10, 14];

/** YYYY-MM-DD plus whole days (calendar arithmetic on UTC midnight, no time-zone drift). */
const addDays = (isoDate: string, days: number) =>
	new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export function HolidayCard({
	shop,
	saving,
	onSave,
}: {
	shop: ShopView;
	saving: boolean;
	onSave: (body: ShopSettingsBody) => void;
}) {
	const { t, lang } = useLang();
	const today = pakistanDate(new Date());
	const [startOffset, setStartOffset] = useState(0);
	const [length, setLength] = useState(3);
	const [note, setNote] = useState('');
	const holiday = shop.holiday;

	if (holiday) {
		const running = holiday.from <= today;
		return (
			<Card style={styles.gap}>
				<AppText variant="heading" color={colors.ink.strong}>
					{running ? t('shopSettings.holiday.running') : t('shopSettings.holiday.upcoming')}
				</AppText>
				<AppText weight="semibold" color={colors.ink.strong}>
					{t('shopSettings.holiday.range', {
						from: formatDay(holiday.from, lang),
						to: formatDay(holiday.to, lang),
					})}
				</AppText>
				{holiday.note ? (
					<AppText variant="small" color={colors.ink.muted}>
						“{holiday.note}”
					</AppText>
				) : null}
				<Button
					testID="end-holiday"
					kind="secondary"
					icon="close-circle-outline"
					title={t('shopSettings.holiday.end')}
					loading={saving}
					onPress={() => onSave({ holiday: null })}
				/>
			</Card>
		);
	}

	const from = addDays(today, startOffset);
	const to = addDays(from, length - 1);
	const starts = [
		{ offset: 0, label: t('shopSettings.holiday.today') },
		{ offset: 1, label: t('shopSettings.holiday.tomorrow') },
		{ offset: 2, label: t('shopSettings.holiday.dayAfter') },
	];

	return (
		<Card style={styles.gap}>
			<AppText variant="heading" color={colors.ink.strong}>
				{t('shopSettings.holiday.title')}
			</AppText>
			<AppText variant="small" color={colors.ink.muted}>
				{t('shopSettings.holiday.help')}
			</AppText>
			<AppText weight="semibold">{t('shopSettings.holiday.start')}</AppText>
			<View style={styles.chips}>
				{starts.map((s) => (
					<Chip
						key={s.offset}
						label={s.label}
						selected={startOffset === s.offset}
						onPress={() => setStartOffset(s.offset)}
					/>
				))}
			</View>
			<AppText weight="semibold">{t('shopSettings.holiday.length')}</AppText>
			<View style={[styles.chips, styles.ltr]}>
				{LENGTHS.map((n) => (
					<Chip key={n} label={String(n)} selected={length === n} onPress={() => setLength(n)} />
				))}
			</View>
			<TextField
				label={t('shopSettings.holiday.note')}
				placeholder={t('shopSettings.holiday.notePlaceholder')}
				value={note}
				onChangeText={setNote}
				maxLength={120}
			/>
			<AppText weight="semibold" color={colors.brand[700]}>
				{t('shopSettings.holiday.range', {
					from: formatDay(from, lang),
					to: formatDay(to, lang),
				})}
			</AppText>
			<Button
				testID="set-holiday"
				icon="calendar-outline"
				title={t('shopSettings.holiday.set')}
				loading={saving}
				onPress={() => onSave({ holiday: { from, to, note: note.trim() || null } })}
			/>
		</Card>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space[3] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	ltr: { direction: 'ltr' },
});
