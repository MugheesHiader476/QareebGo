/**
 * Base building blocks, converted from the web template (docs/plan/10 §0):
 *   Screen (page + RTL), AppText, Button, TextField, Card, Chip, Stepper, ProductCard,
 *   BottomSheet (replaces web dropdowns), Header, IconButton, Avatar, SectionHeader,
 *   ListGroup + ListRow (settings-style lists), Notice.
 * Rules: touch targets ≥ 48 dp (main buttons 56), icon + text, Urdu right-to-left.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR, type Paisa } from '@qareebgo/shared';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
	AccessibilityInfo,
	ActivityIndicator,
	Animated,
	KeyboardAvoidingView,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
	Text as RNText,
	type StyleProp,
	type TextInputInstance,
	type TextInputProps,
	type TextStyle,
	type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLang } from '@/i18n';
import logoSymbol from '../../assets/symbol.png';
import { colors, radius, shadow, space, touch, typeStyle, type TextVariant } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Page wrapper: safe area + right-to-left layout for Urdu (no app restart needed). */
export function Screen({
	children,
	scroll = true,
	style,
}: {
	children: ReactNode;
	scroll?: boolean;
	style?: StyleProp<ViewStyle>;
}) {
	const { rtl } = useLang();
	const content = scroll ? (
		<ScrollView
			contentContainerStyle={[styles.screenContent, style]}
			keyboardShouldPersistTaps="handled">
			{children}
		</ScrollView>
	) : (
		<View style={[styles.screenContent, styles.flex, style]}>{children}</View>
	);
	return (
		<SafeAreaView
			style={[styles.flex, styles.screen, { direction: rtl ? 'rtl' : 'ltr' }]}
			edges={['top', 'left', 'right']}>
			<KeyboardAvoidingView style={styles.flex} behavior="padding">
				{content}
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}

/** Text in the right font for Urdu or English, aligned to the reading direction. */
export function AppText({
	children,
	variant = 'body',
	weight,
	color = colors.ink.DEFAULT,
	center,
	style,
	numberOfLines,
	testID,
	onPress,
}: {
	children: ReactNode;
	testID?: string;
	/** Makes the text an inline link (e.g. "Terms" inside a sentence). */
	onPress?: () => void;
	variant?: TextVariant;
	weight?: 'regular' | 'semibold' | 'bold';
	color?: string;
	center?: boolean;
	style?: StyleProp<TextStyle>;
	numberOfLines?: number;
}) {
	const { lang, rtl } = useLang();
	return (
		<RNText
			testID={testID}
			numberOfLines={numberOfLines}
			{...(onPress ? { onPress, accessibilityRole: 'link' as const } : {})}
			style={[
				typeStyle(variant, lang, weight),
				{
					color,
					textAlign: center ? 'center' : rtl ? 'right' : 'left',
					writingDirection: rtl ? 'rtl' : 'ltr',
				},
				style,
			]}>
			{children}
		</RNText>
	);
}

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
	title,
	onPress,
	kind = 'primary',
	icon,
	loading,
	disabled,
	compact,
	testID,
}: {
	title: string;
	onPress: () => void;
	kind?: ButtonKind;
	icon?: IconName;
	loading?: boolean;
	disabled?: boolean;
	compact?: boolean;
	testID?: string;
}) {
	const palette = BUTTON_COLORS[kind];
	const inactive = disabled || loading;
	return (
		<Pressable
			testID={testID}
			accessibilityRole="button"
			accessibilityState={{ disabled: inactive, busy: loading }}
			disabled={inactive}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				{
					minHeight: compact ? touch.min : touch.primary,
					backgroundColor: palette.bg,
					borderColor: palette.border,
				},
				kind === 'primary' && !inactive ? shadow.card : null,
				pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] },
				inactive && { opacity: 0.5 },
			]}>
			{loading ? (
				<ActivityIndicator color={palette.fg} />
			) : (
				<>
					{icon ? <Ionicons name={icon} size={20} color={palette.fg} /> : null}
					<AppText variant="label" weight="bold" color={palette.fg} center>
						{title}
					</AppText>
				</>
			)}
		</Pressable>
	);
}

const BUTTON_COLORS: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
	primary: { bg: colors.brand[600], fg: colors.ink.inverse, border: colors.brand[600] },
	secondary: {
		bg: colors.surface.DEFAULT,
		fg: colors.brand[700],
		border: colors.surface.lineStrong,
	},
	ghost: { bg: 'transparent', fg: colors.brand[700], border: 'transparent' },
	danger: {
		bg: colors.status.problem.bg,
		fg: colors.status.problem.fg,
		border: colors.status.problem.bg,
	},
};

export function TextField({
	label,
	error,
	prefix,
	...input
}: TextInputProps & { label: string; error?: string | null; prefix?: string }) {
	const { lang, rtl } = useLang();
	const [focused, setFocused] = useState(false);
	return (
		<View style={styles.field}>
			<AppText variant="small" weight="semibold" color={colors.ink.strong}>
				{label}
			</AppText>
			<View
				style={[
					styles.inputRow,
					// Phone numbers and codes read left-to-right even in Urdu.
					prefix || input.keyboardType === 'number-pad' ? { direction: 'ltr' } : null,
					focused ? styles.inputFocused : null,
					error ? { borderColor: colors.status.problem.fg } : null,
				]}>
				{prefix ? (
					<AppText weight="semibold" color={colors.ink.muted} style={styles.prefix}>
						{prefix}
					</AppText>
				) : null}
				<TextInput
					placeholderTextColor={colors.ink.subtle}
					{...input}
					onFocus={(e) => {
						setFocused(true);
						input.onFocus?.(e);
					}}
					onBlur={(e) => {
						setFocused(false);
						input.onBlur?.(e);
					}}
					style={[
						styles.input,
						typeStyle('body', lang),
						{ textAlign: rtl && !prefix && input.keyboardType !== 'number-pad' ? 'right' : 'left' },
					]}
				/>
			</View>
			{error ? (
				<AppText variant="small" color={colors.status.problem.fg}>
					{error}
				</AppText>
			) : null}
		</View>
	);
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
	return <View style={[styles.card, shadow.card, style]}>{children}</View>;
}

/** Coloured message box with an icon (never colour alone — docs/plan/10 §1). */
export function Notice({
	tone,
	children,
}: {
	tone: 'info' | 'success' | 'problem';
	children: ReactNode;
}) {
	const palette =
		tone === 'success'
			? colors.status.done
			: tone === 'problem'
				? colors.status.problem
				: colors.status.progress;
	const icon: IconName =
		tone === 'success'
			? 'checkmark-circle'
			: tone === 'problem'
				? 'alert-circle'
				: 'information-circle';
	return (
		<View
			accessibilityRole="alert"
			style={[styles.notice, { backgroundColor: palette.bg, borderColor: `${palette.fg}26` }]}>
			<Ionicons name={icon} size={22} color={palette.fg} />
			<AppText color={palette.fg} style={styles.flex}>
				{children}
			</AppText>
		</View>
	);
}

export function Chip({
	label,
	selected,
	onPress,
	icon,
}: {
	label: string;
	selected?: boolean;
	onPress?: () => void;
	icon?: IconName;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected }}
			onPress={onPress}
			style={[styles.chip, selected ? styles.chipSelected : null]}>
			{icon ? (
				<Ionicons name={icon} size={16} color={selected ? colors.ink.inverse : colors.ink.muted} />
			) : null}
			<AppText
				variant="small"
				weight="semibold"
				color={selected ? colors.ink.inverse : colors.ink.strong}>
				{label}
			</AppText>
		</Pressable>
	);
}

/** − qty + control; capped like the web basket (max 99). */
export function Stepper({
	value,
	onChange,
	max = 99,
}: {
	value: number;
	onChange: (next: number) => void;
	max?: number;
}) {
	return (
		<View style={styles.stepper}>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="−"
				onPress={() => onChange(Math.max(0, value - 1))}
				style={styles.stepperButton}>
				<Ionicons name="remove" size={22} color={colors.brand[700]} />
			</Pressable>
			<AppText variant="label" center style={styles.stepperValue}>
				{String(value)}
			</AppText>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="+"
				disabled={value >= max}
				onPress={() => onChange(Math.min(max, value + 1))}
				style={styles.stepperButton}>
				<Ionicons name="add" size={22} color={colors.brand[700]} />
			</Pressable>
		</View>
	);
}

export function ProductCard({
	name,
	unit,
	pricePaisa,
	compareAtPaisa,
	shopName,
	imageUri,
	quantity,
	onChangeQuantity,
	addLabel,
}: {
	name: string;
	unit: string;
	pricePaisa: Paisa;
	compareAtPaisa?: Paisa | null;
	shopName: string;
	imageUri?: string;
	quantity: number;
	onChangeQuantity: (next: number) => void;
	addLabel: string;
}) {
	return (
		<Card style={styles.productCard}>
			<View style={styles.productImage}>
				{imageUri ? (
					<Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
				) : (
					<Ionicons name="basket-outline" size={36} color={colors.brand[400]} />
				)}
			</View>
			<AppText weight="semibold" numberOfLines={2}>
				{name}
			</AppText>
			<AppText variant="small" color={colors.ink.muted}>
				{unit} · {shopName}
			</AppText>
			<View style={styles.priceRow}>
				<AppText weight="bold" color={colors.brand[700]}>
					{formatPKR(pricePaisa)}
				</AppText>
				{compareAtPaisa ? (
					<AppText variant="small" color={colors.ink.muted} style={styles.strike}>
						{formatPKR(compareAtPaisa)}
					</AppText>
				) : null}
			</View>
			{quantity > 0 ? (
				<Stepper value={quantity} onChange={onChangeQuantity} />
			) : (
				<Button
					compact
					kind="secondary"
					icon="add"
					title={addLabel}
					onPress={() => onChangeQuantity(1)}
				/>
			)}
		</Card>
	);
}

/** Panel that slides up from the bottom — replaces the web template's dropdowns. */
export function BottomSheet({
	visible,
	onClose,
	title,
	children,
}: {
	visible: boolean;
	onClose: () => void;
	title: string;
	children: ReactNode;
}) {
	const { rtl } = useLang();
	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<Pressable accessibilityLabel="close" style={styles.backdrop} onPress={onClose} />
			<View style={[styles.sheet, { direction: rtl ? 'rtl' : 'ltr' }]}>
				<View style={styles.sheetHandle} />
				<AppText variant="heading">{title}</AppText>
				<View style={styles.sheetBody}>{children}</View>
			</View>
		</Modal>
	);
}

/** Screen title row with optional back button (arrow flips for Urdu). */
export function Header({
	title,
	subtitle,
	onBack,
	right,
}: {
	title: string;
	subtitle?: string;
	onBack?: () => void;
	right?: ReactNode;
}) {
	const { rtl } = useLang();
	return (
		<View style={styles.header}>
			{onBack ? (
				<IconButton icon={rtl ? 'arrow-forward' : 'arrow-back'} label="back" onPress={onBack} />
			) : null}
			{title || subtitle || right ? (
				<View style={styles.headerRow}>
					<View style={styles.flex}>
						{title ? (
							<AppText variant="title" color={colors.ink.strong}>
								{title}
							</AppText>
						) : null}
						{subtitle ? <AppText color={colors.ink.muted}>{subtitle}</AppText> : null}
					</View>
					{right}
				</View>
			) : null}
		</View>
	);
}

/** Round icon-only button (back, close, more). */
export function IconButton({
	icon,
	label,
	onPress,
	color = colors.ink.strong,
	badge,
}: {
	icon: IconName;
	label: string;
	onPress: () => void;
	color?: string;
	badge?: boolean;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [styles.iconButton, shadow.card, pressed && { opacity: 0.8 }]}>
			<Ionicons name={icon} size={22} color={color} />
			{badge ? <View style={styles.iconBadge} /> : null}
		</Pressable>
	);
}

/** Round picture with initials when there is no photo (Instagram-style profile head). */
export function Avatar({
	name,
	size = 56,
	color = colors.brand[600],
}: {
	name?: string | null;
	size?: number;
	color?: string;
}) {
	const initials =
		(name ?? '')
			.trim()
			.split(/\s+/)
			.slice(0, 2)
			.map((w) => w.charAt(0).toUpperCase())
			.join('') || '?';
	return (
		<View
			style={[
				styles.avatar,
				{ width: size, height: size, borderRadius: size / 2, backgroundColor: color },
			]}>
			<RNText style={[styles.avatarText, { fontSize: Math.round(size * 0.38) }]}>{initials}</RNText>
		</View>
	);
}

/** Title above a group of content, with an optional "See all" style action. */
export function SectionHeader({
	title,
	action,
}: {
	title: string;
	action?: { label: string; onPress: () => void };
}) {
	const { rtl } = useLang();
	return (
		<View style={styles.sectionHeader}>
			<AppText variant="heading" color={colors.ink.strong} style={styles.flex}>
				{title}
			</AppText>
			{action ? (
				<Pressable
					accessibilityRole="button"
					onPress={action.onPress}
					hitSlop={8}
					style={styles.sectionAction}>
					<AppText variant="small" weight="semibold" color={colors.brand[700]}>
						{action.label}
					</AppText>
					<Ionicons
						name={rtl ? 'chevron-back' : 'chevron-forward'}
						size={16}
						color={colors.brand[700]}
					/>
				</Pressable>
			) : null}
		</View>
	);
}

/** Settings-style group: a white rounded box of ListRows with thin lines between them. */
export function ListGroup({ title, children }: { title?: string; children: ReactNode }) {
	return (
		<View style={styles.listGroupWrap}>
			{title ? (
				<AppText
					variant="small"
					weight="semibold"
					color={colors.ink.muted}
					style={styles.listGroupTitle}>
					{title}
				</AppText>
			) : null}
			<View style={[styles.listGroup, shadow.card]}>{children}</View>
		</View>
	);
}

export function ListRow({
	icon,
	iconColor = colors.brand[600],
	title,
	subtitle,
	value,
	onPress,
	danger,
	last,
	right,
	testID,
}: {
	icon: IconName;
	iconColor?: string;
	title: string;
	subtitle?: string;
	value?: string;
	onPress?: () => void;
	danger?: boolean;
	last?: boolean;
	right?: ReactNode;
	testID?: string;
}) {
	const { rtl } = useLang();
	const tint = danger ? colors.status.problem.fg : iconColor;
	return (
		<Pressable
			testID={testID}
			accessibilityRole={onPress ? 'button' : undefined}
			disabled={!onPress}
			onPress={onPress}
			style={({ pressed }) => [
				styles.listRow,
				pressed && { backgroundColor: colors.surface.soft },
			]}>
			<View
				style={[
					styles.listIcon,
					{ backgroundColor: danger ? colors.status.problem.bg : `${tint}1A` },
				]}>
				<Ionicons name={icon} size={20} color={tint} />
			</View>
			<View style={[styles.flex, styles.listText, !last && styles.listLine]}>
				<View style={styles.flex}>
					<AppText weight="semibold" color={danger ? colors.status.problem.fg : colors.ink.strong}>
						{title}
					</AppText>
					{subtitle ? (
						<AppText variant="small" color={colors.ink.muted}>
							{subtitle}
						</AppText>
					) : null}
				</View>
				{value ? (
					<AppText variant="small" color={colors.ink.muted}>
						{value}
					</AppText>
				) : null}
				{right}
				{onPress && !right ? (
					<Ionicons
						name={rtl ? 'chevron-back' : 'chevron-forward'}
						size={18}
						color={colors.ink.subtle}
					/>
				) : null}
			</View>
		</Pressable>
	);
}

/** Horizontally scrolling row of chips (filters, categories, sort). */
export function ChipRow({ children }: { children: ReactNode }) {
	return (
		<ScrollView
			horizontal
			showsHorizontalScrollIndicator={false}
			contentContainerStyle={styles.chipRow}
			style={styles.chipRowOuter}>
			{children}
		</ScrollView>
	);
}

/** Two to four equal choices in one pill (order tabs, periods). */
export function Segmented<T extends string>({
	value,
	options,
	onChange,
}: {
	value: T;
	options: { value: T; label: string; count?: number }[];
	onChange: (next: T) => void;
}) {
	return (
		<View style={styles.segmented} accessibilityRole="tablist">
			{options.map((o) => {
				const on = o.value === value;
				return (
					<Pressable
						key={o.value}
						accessibilityRole="tab"
						accessibilityState={{ selected: on }}
						onPress={() => onChange(o.value)}
						style={[styles.segment, on && [styles.segmentOn, shadow.card]]}>
						<AppText
							variant="small"
							weight={on ? 'bold' : 'semibold'}
							color={on ? colors.ink.strong : colors.ink.muted}
							numberOfLines={1}>
							{o.label}
						</AppText>
						{o.count ? (
							<View style={[styles.segmentCount, on && styles.segmentCountOn]}>
								<AppText
									variant="small"
									weight="bold"
									color={on ? colors.ink.inverse : colors.ink.strong}>
									{String(o.count)}
								</AppText>
							</View>
						) : null}
					</Pressable>
				);
			})}
		</View>
	);
}

/** Sticky panel at the bottom of a screen for its main action (checkout, add to basket). */
export function ActionBar({ children }: { children: ReactNode }) {
	const insets = useSafeAreaInsets();
	const { rtl } = useLang();
	return (
		<View
			style={[
				styles.actionBar,
				{ paddingBottom: Math.max(insets.bottom, space[3]), direction: rtl ? 'rtl' : 'ltr' },
			]}>
			{children}
		</View>
	);
}

/** A number with its label — money and counts on dashboards. */
export function StatTile({
	label,
	value,
	icon,
	hint,
	tone,
}: {
	label: string;
	value: string;
	icon: IconName;
	hint?: string;
	tone?: 'problem' | 'done';
}) {
	const fg = tone ? colors.status[tone].fg : colors.ink.strong;
	return (
		<View style={[styles.stat, shadow.card]}>
			<View style={styles.statHead}>
				<Ionicons name={icon} size={16} color={colors.ink.muted} />
				<AppText variant="small" color={colors.ink.muted} numberOfLines={1} style={styles.flex}>
					{label}
				</AppText>
			</View>
			<AppText variant="heading" color={fg} numberOfLines={1}>
				{value}
			</AppText>
			{hint ? (
				<AppText variant="small" color={colors.ink.subtle} numberOfLines={2}>
					{hint}
				</AppText>
			) : null}
		</View>
	);
}

/** Grey placeholder blocks while data loads (gently pulses unless the phone asks for less motion). */
export function Skeleton({ rows = 3, height = 72 }: { rows?: number; height?: number }) {
	const pulse = useRef(new Animated.Value(0.55)).current;
	useEffect(() => {
		let loop: Animated.CompositeAnimation | undefined;
		void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
			if (reduce) return;
			loop = Animated.loop(
				Animated.sequence([
					Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
					Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
				]),
			);
			loop.start();
		});
		return () => loop?.stop();
	}, [pulse]);
	return (
		<View style={styles.skeletonWrap} accessibilityLabel="loading" accessibilityRole="progressbar">
			{Array.from({ length: rows }, (_, i) => (
				<Animated.View key={i} style={[styles.skeleton, { height, opacity: pulse }]} />
			))}
		</View>
	);
}

/** ★★★★☆ with the number — read-only. */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
	return (
		<View style={styles.stars} accessibilityLabel={`${value.toFixed(1)} / 5`}>
			{[1, 2, 3, 4, 5].map((n) => (
				<Ionicons
					key={n}
					name={value >= n ? 'star' : value >= n - 0.5 ? 'star-half' : 'star-outline'}
					size={size}
					color="#c98a0b"
				/>
			))}
		</View>
	);
}

/** One box per digit over a hidden input (login code, delivery code); always left-to-right. */
export function CodeBoxes({
	value,
	length,
	onChange,
	testID,
	autoFocus,
	error,
}: {
	value: string;
	length: number;
	onChange: (next: string) => void;
	testID?: string;
	autoFocus?: boolean;
	error?: boolean;
}) {
	const input = useRef<TextInputInstance>(null);
	const [focused, setFocused] = useState(false);
	return (
		<Pressable
			accessibilityRole="none"
			onPress={() => input.current?.focus()}
			style={styles.codeRow}>
			{Array.from({ length }, (_, i) => {
				const current = focused && i === Math.min(value.length, length - 1);
				return (
					<View
						key={i}
						style={[
							styles.codeBox,
							value[i] ? styles.codeBoxFilled : null,
							current ? styles.codeBoxCurrent : null,
							error ? { borderColor: colors.status.problem.fg } : null,
						]}>
						<RNText style={styles.codeDigit}>{value[i] ?? ''}</RNText>
					</View>
				);
			})}
			<TextInput
				ref={input}
				testID={testID}
				value={value}
				onChangeText={(v) => onChange(v.replace(/[^0-9]/g, '').slice(0, length))}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				keyboardType="number-pad"
				autoComplete="sms-otp"
				textContentType="oneTimeCode"
				maxLength={length}
				autoFocus={autoFocus}
				caretHidden
				style={styles.codeHidden}
			/>
		</Pressable>
	);
}

export function Divider() {
	return <View style={styles.divider} />;
}

export function Logo({ size = 72 }: { size?: number }) {
	return (
		<Image
			source={logoSymbol}
			style={{ width: size, height: size, alignSelf: 'center' }}
			contentFit="contain"
			accessibilityLabel="QareebGo"
		/>
	);
}

export const styles = StyleSheet.create({
	flex: { flex: 1 },
	screen: { backgroundColor: colors.surface.soft },
	screenContent: { padding: space[4], paddingBottom: space[10], gap: space[4], flexGrow: 1 },
	button: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: space[2],
		borderRadius: 14,
		borderWidth: 1,
		paddingHorizontal: space[5],
	},
	field: { gap: space[2] },
	inputRow: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: touch.primary,
		borderWidth: 1,
		borderColor: colors.surface.lineStrong,
		borderRadius: 14,
		paddingHorizontal: space[4],
		backgroundColor: colors.surface.DEFAULT,
	},
	inputFocused: { borderColor: colors.brand[600], borderWidth: 1.5 },
	prefix: { marginRight: space[2] },
	input: { flex: 1, color: colors.ink.strong, paddingVertical: space[3] },
	card: {
		backgroundColor: colors.surface.DEFAULT,
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.line,
		padding: space[4],
		gap: space[2],
	},
	notice: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: space[2],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[1],
		minHeight: 40,
		paddingHorizontal: space[4],
		borderRadius: radius.full,
		borderWidth: 1,
		borderColor: colors.surface.lineStrong,
		backgroundColor: colors.surface.DEFAULT,
	},
	chipSelected: { backgroundColor: colors.ink.strong, borderColor: colors.ink.strong },
	stepper: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		borderRadius: 14,
		borderWidth: 1,
		borderColor: colors.surface.lineStrong,
		backgroundColor: colors.surface.DEFAULT,
		direction: 'ltr',
	},
	stepperButton: {
		width: touch.min,
		height: touch.min,
		alignItems: 'center',
		justifyContent: 'center',
	},
	stepperValue: { minWidth: 32 },
	productCard: { flex: 1, padding: space[3] },
	productImage: {
		height: 120,
		borderRadius: radius.lg,
		backgroundColor: colors.surface.tint,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
	strike: { textDecorationLine: 'line-through' },
	backdrop: { flex: 1, backgroundColor: 'rgba(17, 30, 22, 0.45)' },
	sheet: {
		backgroundColor: colors.surface.DEFAULT,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		padding: space[5],
		paddingBottom: space[8],
		gap: space[3],
	},
	sheetHandle: {
		alignSelf: 'center',
		width: 44,
		height: 5,
		borderRadius: radius.full,
		backgroundColor: colors.surface.lineStrong,
	},
	sheetBody: { gap: space[3] },
	chipRowOuter: { flexGrow: 0, marginHorizontal: -space[4] },
	chipRow: { gap: space[2], paddingHorizontal: space[4], paddingVertical: 2 },
	segmented: {
		flexDirection: 'row',
		padding: 4,
		gap: 4,
		borderRadius: 14,
		backgroundColor: '#ecece6',
	},
	segment: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: space[1],
		minHeight: 40,
		borderRadius: 10,
		paddingHorizontal: space[2],
	},
	segmentOn: { backgroundColor: colors.surface.DEFAULT },
	segmentCount: {
		minWidth: 20,
		paddingHorizontal: 5,
		height: 20,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.lineStrong,
	},
	segmentCountOn: { backgroundColor: colors.brand[600] },
	actionBar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		paddingHorizontal: space[4],
		paddingTop: space[3],
		backgroundColor: colors.surface.DEFAULT,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.surface.lineStrong,
	},
	stat: {
		flex: 1,
		gap: space[1],
		padding: space[4],
		borderRadius: 18,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.line,
	},
	statHead: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	skeletonWrap: { gap: space[3] },
	skeleton: { borderRadius: 18, backgroundColor: '#e8e8e2' },
	stars: { flexDirection: 'row', gap: 1, direction: 'ltr' },
	divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.surface.lineStrong },
	codeRow: { flexDirection: 'row', gap: space[2], direction: 'ltr' },
	codeBox: {
		flex: 1,
		height: 60,
		borderRadius: 14,
		borderWidth: 1.5,
		borderColor: colors.surface.lineStrong,
		backgroundColor: colors.surface.DEFAULT,
		alignItems: 'center',
		justifyContent: 'center',
	},
	codeBoxFilled: { borderColor: colors.ink.subtle },
	codeBoxCurrent: { borderColor: colors.brand[600], borderWidth: 2 },
	codeDigit: { fontSize: 26, fontFamily: 'Inter_700Bold', color: colors.ink.strong },
	codeHidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
	header: { gap: space[3], paddingTop: space[1] },
	headerRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	iconButton: {
		width: 44,
		height: 44,
		borderRadius: 22,
		backgroundColor: colors.surface.DEFAULT,
		alignItems: 'center',
		justifyContent: 'center',
	},
	iconBadge: {
		position: 'absolute',
		top: 9,
		right: 10,
		width: 9,
		height: 9,
		borderRadius: 5,
		backgroundColor: colors.status.problem.fg,
		borderWidth: 1.5,
		borderColor: colors.surface.DEFAULT,
	},
	avatar: { alignItems: 'center', justifyContent: 'center' },
	avatarText: { color: colors.ink.inverse, fontFamily: 'Inter_700Bold' },
	sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[2] },
	sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32 },
	listGroupWrap: { gap: space[2] },
	listGroupTitle: { paddingHorizontal: space[2], textTransform: 'uppercase', letterSpacing: 0.6 },
	listGroup: {
		backgroundColor: colors.surface.DEFAULT,
		borderRadius: 18,
		overflow: 'hidden',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.line,
	},
	listRow: { flexDirection: 'row', alignItems: 'center', paddingStart: space[4], gap: space[3] },
	listIcon: {
		width: 36,
		height: 36,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	listText: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: touch.primary + 4,
		paddingVertical: space[3],
		paddingEnd: space[4],
	},
	listLine: {
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: colors.surface.lineStrong,
	},
});
