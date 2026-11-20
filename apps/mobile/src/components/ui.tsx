/**
 * Base building blocks, converted from the web template (docs/plan/10 §0):
 *   Screen (page + RTL), AppText, Button, TextField, Card, Chip, Stepper, ProductCard,
 *   BottomSheet (replaces web dropdowns), Header, Notice.
 * Rules: touch targets ≥ 48 dp (main buttons 56), icon + text, Urdu right-to-left.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatPKR, type Paisa } from '@qareebgo/shared';
import { Image } from 'expo-image';
import type { ComponentProps, ReactNode } from 'react';
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
	Text as RNText,
	type StyleProp,
	type TextInputProps,
	type TextStyle,
	type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
}: {
	children: ReactNode;
	testID?: string;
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
				pressed && { opacity: 0.85 },
				inactive && { opacity: 0.55 },
			]}>
			{loading ? (
				<ActivityIndicator color={palette.fg} />
			) : (
				<>
					{icon ? <Ionicons name={icon} size={20} color={palette.fg} /> : null}
					<AppText variant="label" color={palette.fg} center>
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
		bg: colors.surface.DEFAULT,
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
	return (
		<View style={styles.field}>
			<AppText variant="label" color={colors.ink.strong}>
				{label}
			</AppText>
			<View
				style={[
					styles.inputRow,
					// Phone numbers and codes read left-to-right even in Urdu.
					prefix || input.keyboardType === 'number-pad' ? { direction: 'ltr' } : null,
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
		<View accessibilityRole="alert" style={[styles.notice, { backgroundColor: palette.bg }]}>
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
				<Ionicons name={icon} size={16} color={selected ? colors.ink.inverse : colors.brand[700]} />
			) : null}
			<AppText
				variant="small"
				weight="semibold"
				color={selected ? colors.ink.inverse : colors.brand[700]}>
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
}: {
	title: string;
	subtitle?: string;
	onBack?: () => void;
}) {
	const { rtl } = useLang();
	return (
		<View style={styles.header}>
			{onBack ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="back"
					onPress={onBack}
					style={styles.backButton}>
					<Ionicons
						name={rtl ? 'arrow-forward' : 'arrow-back'}
						size={24}
						color={colors.ink.strong}
					/>
				</Pressable>
			) : null}
			<AppText variant="title" color={colors.ink.strong}>
				{title}
			</AppText>
			{subtitle ? <AppText color={colors.ink.muted}>{subtitle}</AppText> : null}
		</View>
	);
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
	screen: { backgroundColor: colors.surface.DEFAULT },
	screenContent: { padding: space[5], gap: space[4], flexGrow: 1 },
	button: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: space[2],
		borderRadius: radius.lg,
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
		borderRadius: radius.lg,
		paddingHorizontal: space[4],
		backgroundColor: colors.surface.DEFAULT,
	},
	prefix: { marginRight: space[2] },
	input: { flex: 1, color: colors.ink.strong, paddingVertical: space[3] },
	card: {
		backgroundColor: colors.surface.DEFAULT,
		borderRadius: radius.xl,
		borderWidth: 1,
		borderColor: colors.surface.line,
		padding: space[4],
		gap: space[2],
	},
	notice: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: space[2],
		padding: space[3],
		borderRadius: radius.md,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[1],
		minHeight: touch.min,
		paddingHorizontal: space[4],
		borderRadius: radius.full,
		borderWidth: 1,
		borderColor: colors.brand[300],
		backgroundColor: colors.brand[50],
	},
	chipSelected: { backgroundColor: colors.brand[600], borderColor: colors.brand[600] },
	stepper: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.brand[300],
		backgroundColor: colors.brand[50],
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
		height: 110,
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
		borderTopLeftRadius: radius.xl,
		borderTopRightRadius: radius.xl,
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
	header: { gap: space[1] },
	backButton: {
		width: touch.min,
		height: touch.min,
		justifyContent: 'center',
		marginBottom: space[1],
	},
});
