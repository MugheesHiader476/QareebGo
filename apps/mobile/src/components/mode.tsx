/** Mode shells (Buyer / My Shop / Rider): tabs, placeholders, account screen, mode switcher. */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Lang } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, router, Tabs } from 'expo-router';
import { useState } from 'react';
import {
	ActivityIndicator,
	Linking,
	Pressable,
	StyleSheet,
	View,
	useWindowDimensions,
	Switch,
} from 'react-native';
import { useDataSaver } from '@/state/data-saver';
import { api, APP_VERSION, clearLocalData } from '@/api';

/** Public pages (privacy, terms, support) — EXPO_PUBLIC_WEB_URL, e.g. https://qareebgo.pk. */
const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/$/, '');
import { errorMessage, useLang } from '@/i18n';
import { PasswordField } from '@/onboarding/password-field';
import { useSession, type Mode } from '@/state/session';
import { type PermissionKind, usePermissions } from './permissions';
import { colors, radius, space, touch, typeStyle } from '@/theme';
import {
	AppText,
	Avatar,
	BottomSheet,
	Button,
	Card,
	Header,
	ListGroup,
	ListRow,
	Logo,
	Notice,
	Screen,
	TextField,
	type IconName,
} from './ui';

export const MODE_COLOR: Record<Mode, string> = {
	buyer: colors.brand[600],
	shop: colors.brand[600],
	rider: colors.brand[600],
};

export type TabDef = {
	name: string;
	titleKey: string;
	icon: IconName;
	/** Count shown on the tab (basket items) — a saffron mark with ink digits (7.4 : 1). */
	badge?: number;
};

/** Bottom tabs for one mode, in the mode's colour. Logged-out users go back to the start. */
export function ModeTabs({ mode, tabs }: { mode: Mode; tabs: TabDef[] }) {
	const { t, lang, rtl } = useLang();
	const { width } = useWindowDimensions();
	const loggedIn = useSession((s) => s.loggedIn);
	if (!loggedIn) return <Redirect href="/" />;
	return (
		<Tabs
			screenOptions={{
				headerShown: false,
				tabBarActiveTintColor: MODE_COLOR[mode],
				tabBarInactiveTintColor: colors.ink.muted,
				tabBarLabelStyle: {
					...typeStyle('small', lang, 'semibold'),
					// Five labels must fit a 320 dp phone.
					fontSize: width < 360 ? 11 : 12,
					lineHeight: undefined,
				},
				// Flat bar with a hairline edge; the active tab = filled icon + brand colour + label.
				// Bottom tabs add the gesture-bar inset themselves (applied once).
				tabBarStyle: {
					minHeight: 66,
					paddingTop: space[2],
					backgroundColor: colors.surface.DEFAULT,
					borderTopWidth: StyleSheet.hairlineWidth,
					borderTopColor: colors.surface.lineStrong,
					elevation: 0,
					direction: rtl ? 'rtl' : 'ltr',
				},
			}}>
			{tabs.map((tab) => (
				<Tabs.Screen
					key={tab.name}
					name={tab.name}
					options={{
						title: t(tab.titleKey),
						tabBarBadge: tab.badge ? (tab.badge > 99 ? '99+' : tab.badge) : undefined,
						tabBarBadgeStyle: {
							backgroundColor: colors.saffron.DEFAULT,
							color: colors.saffron.on,
							...typeStyle('small', 'en', 'bold'),
							fontSize: 11,
							lineHeight: undefined,
						},
						tabBarIcon: ({ color, focused }) => (
							<Ionicons
								name={focused ? tab.icon : (`${String(tab.icon)}-outline` as IconName)}
								color={String(color)}
								size={24}
							/>
						),
					}}
				/>
			))}
		</Tabs>
	);
}

/** Empty tab with a friendly "coming in milestone X" message. */
export function PlaceholderTab({
	titleKey,
	bodyKey,
	icon,
	mode,
}: {
	titleKey: string;
	bodyKey: string;
	icon: IconName;
	mode: Mode;
}) {
	const { t } = useLang();
	return (
		<Screen>
			<ModeBadge mode={mode} />
			<Header title={t(titleKey)} />
			<Card style={styles.placeholder}>
				<View style={[styles.placeholderIcon, { backgroundColor: colors.surface.tint }]}>
					<Ionicons name={icon} size={36} color={MODE_COLOR[mode]} />
				</View>
				<AppText center color={colors.ink.muted}>
					{t(bodyKey)}
				</AppText>
			</Card>
		</Screen>
	);
}

export function ModeBadge({ mode }: { mode: Mode }) {
	const { t } = useLang();
	return (
		<View style={[styles.badge, { backgroundColor: `${MODE_COLOR[mode]}14` }]}>
			<Ionicons name={MODE_ICON[mode]} size={14} color={MODE_COLOR[mode]} />
			<AppText variant="small" weight="semibold" color={MODE_COLOR[mode]}>
				{t(`modes.${mode}`)}
			</AppText>
		</View>
	);
}

const MODE_ICON: Record<Mode, IconName> = {
	buyer: 'bag-handle',
	shop: 'storefront',
	rider: 'bicycle',
};

/** Which permissions each kind of account needs, and why (shown under each row). */
const NEEDS: Record<Mode, PermissionKind[]> = {
	buyer: ['location', 'notifications', 'camera'],
	shop: ['notifications', 'camera', 'location'],
	rider: ['location', 'notifications', 'camera'],
};
/** Without these the role's main task fails (shop: new-order ring; rider: jobs near you). */
const CRITICAL: Record<Mode, PermissionKind[]> = {
	buyer: [],
	shop: ['notifications'],
	rider: ['location', 'notifications'],
};
const PERMISSION_ICON: Record<PermissionKind, IconName> = {
	location: 'location-outline',
	notifications: 'notifications-outline',
	camera: 'camera-outline',
};

/**
 * Account (all account types, D-082): who you are, what the app may use (permissions),
 * notifications, language, help and legal pages, log out, delete the account.
 */
export function AccountScreen({ mode, onBack }: { mode: Mode; onBack?: () => void }) {
	const { t, lang } = useLang();
	const user = useSession((s) => s.user);
	const setLang = useSession((s) => s.setLang);
	const signedOut = useSession((s) => s.signedOut);
	const queryClient = useQueryClient();
	const [sheet, setSheet] = useState<'delete' | 'lang' | null>(null);
	const saveData = useDataSaver((s) => s.on);
	const setSaveData = useDataSaver((s) => s.setOn);
	const [typed, setTyped] = useState('');
	const [deletePassword, setDeletePassword] = useState('');
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const permissions = usePermissions(NEEDS[mode]);
	// Buyers can shop without the camera; only the permissions a role's main task needs warn.
	const missing = CRITICAL[mode].filter(
		(k) => permissions.states[k] === 'ask' || permissions.states[k] === 'blocked',
	);

	const changeLang = async (next: Lang) => {
		await setLang(next);
		api.me
			.update({ preferredLang: next })
			.then((me) => queryClient.setQueryData(['me'], me))
			.catch(() => undefined);
	};

	const logout = async () => {
		setBusy(true);
		await api.auth.logout().catch(() => undefined);
		await clearLocalData();
		await signedOut();
		router.replace('/');
	};

	const deleteAccount = async () => {
		setBusy(true);
		setDeleteError(null);
		try {
			await api.me.deleteAccount(deletePassword);
			await clearLocalData();
			await signedOut();
			router.replace('/');
		} catch (e) {
			const code = (e as { code?: string } | null)?.code;
			setDeleteError(
				code === 'INVALID_CREDENTIALS' ? t('account.deleteWrongPassword') : errorMessage(t, e),
			);
		} finally {
			setBusy(false);
		}
	};

	const permissionRight = (kind: PermissionKind) => {
		const state = permissions.states[kind];
		if (state === 'granted')
			return (
				<View style={[styles.pill, { backgroundColor: colors.status.done.bg }]}>
					<Ionicons name="checkmark" size={14} color={colors.status.done.fg} />
					<AppText variant="small" weight="semibold" color={colors.status.done.fg}>
						{t('permissions.allowed')}
					</AppText>
				</View>
			);
		return (
			<View style={[styles.pill, styles.pillAction]}>
				<AppText variant="small" weight="bold" color={colors.ink.inverse}>
					{state === 'blocked' ? t('permissions.openSettings') : t('permissions.allow')}
				</AppText>
			</View>
		);
	};

	return (
		<Screen>
			<Header title={t('account.title')} {...(onBack ? { onBack } : {})} />

			<View style={styles.profile}>
				<Avatar name={user?.fullName} size={56} color={colors.deep.DEFAULT} />
				<View style={styles.flex}>
					<AppText variant="heading" color={colors.ink.strong} numberOfLines={1}>
						{user?.fullName ?? '—'}
					</AppText>
					<View style={styles.phoneRow}>
						<Ionicons name="call-outline" size={14} color={colors.ink.muted} />
						<AppText variant="small" color={colors.ink.muted} style={styles.ltr}>
							{user?.phone ?? ''}
						</AppText>
					</View>
					<View style={styles.typeRow}>
						<ModeBadge mode={mode} />
					</View>
				</View>
			</View>

			{/* Task-critical permissions stay discoverable: warn at the top when one is missing. */}
			{missing.length > 0 ? (
				<Notice tone="problem">
					{t('account.permissionsMissing', {
						list: missing.map((k) => t(`permissions.${k}.title`)).join(', '),
					})}
				</Notice>
			) : null}

			<ListGroup title={t('account.settings')}>
				<ListRow
					testID="open-inbox"
					icon="notifications-outline"
					title={t('account.notificationHistory')}
					subtitle={t('account.notificationsHint')}
					onPress={() => router.push('/inbox')}
				/>
				<ListRow
					icon="volume-high-outline"
					title={t('account.alertSettings')}
					subtitle={t('account.alertSettingsHint')}
					onPress={() => void Linking.openSettings()}
				/>
				{mode === 'shop' || mode === 'rider' ? (
					<ListRow
						testID="battery-guide"
						icon="battery-charging-outline"
						title={t('account.batteryGuide')}
						subtitle={t('account.batteryGuideHint')}
						onPress={() => router.push('/battery-guide')}
					/>
				) : null}
				{mode === 'buyer' ? (
					<ListRow
						testID="save-data"
						icon="cellular-outline"
						title={t('account.saveData')}
						subtitle={t('account.saveDataHint')}
						right={
							<Switch
								accessibilityLabel={t('account.saveData')}
								value={saveData}
								onValueChange={setSaveData}
								trackColor={{ true: colors.brand[600], false: colors.surface.control }}
								thumbColor={colors.surface.DEFAULT}
							/>
						}
					/>
				) : null}
				{mode === 'buyer' ? (
					<ListRow
						icon="location-outline"
						title={t('account.addresses')}
						onPress={() => router.push('/onboarding/location')}
					/>
				) : null}
				<ListRow
					icon="language-outline"
					title={t('account.language')}
					value={lang === 'ur' ? 'اردو' : 'English'}
					onPress={() => setSheet('lang')}
					last
				/>
			</ListGroup>

			<ListGroup title={t('account.security')}>
				<ListRow
					testID="change-password"
					icon="lock-closed-outline"
					title={t('account.changePassword')}
					onPress={() => router.push('/security/password')}
				/>
				<ListRow
					testID="new-recovery-code"
					icon="key-outline"
					title={t('account.recoveryCode')}
					subtitle={t('account.recoveryCodeHint')}
					onPress={() => router.push('/security/recovery-code')}
					last
				/>
			</ListGroup>

			<ListGroup title={t('permissions.title')}>
				{NEEDS[mode].map((kind, i) => (
					<ListRow
						key={kind}
						testID={`permission-${kind}`}
						icon={PERMISSION_ICON[kind]}
						title={t(`permissions.${kind}.title`)}
						subtitle={t(`permissions.${kind}.${mode}`)}
						right={permissionRight(kind)}
						onPress={
							permissions.states[kind] === 'granted'
								? undefined
								: () => void permissions.allow(kind)
						}
						last={i === NEEDS[mode].length - 1}
					/>
				))}
			</ListGroup>

			<ListGroup title={t('account.about')}>
				{WEB_URL ? (
					<>
						<ListRow
							icon="help-buoy-outline"
							title={t('account.help')}
							onPress={() => void Linking.openURL(`${WEB_URL}/support`)}
						/>
						<ListRow
							icon="shield-checkmark-outline"
							title={t('account.privacy')}
							onPress={() => void Linking.openURL(`${WEB_URL}/privacy`)}
						/>
						<ListRow
							icon="document-text-outline"
							title={t('account.terms')}
							onPress={() => void Linking.openURL(`${WEB_URL}/terms`)}
						/>
					</>
				) : null}
				{__DEV__ ? (
					<ListRow
						icon="color-palette-outline"
						title={t('account.designKit')}
						onPress={() => router.push('/kit')}
					/>
				) : null}
				<ListRow
					icon="information-circle-outline"
					title={t('account.versionLabel')}
					value={APP_VERSION}
					last
				/>
			</ListGroup>

			<ListGroup>
				<ListRow
					testID="logout"
					icon="log-out-outline"
					title={t('account.logout')}
					danger
					onPress={busy ? undefined : () => void logout()}
					right={busy ? <ActivityIndicator color={colors.status.problem.fg} /> : undefined}
				/>
				<ListRow
					testID="delete-account"
					icon="trash-outline"
					title={t('account.deleteAccount')}
					subtitle={t('account.deleteHint')}
					danger
					last
					onPress={() => {
						setTyped('');
						setDeletePassword('');
						setDeleteError(null);
						setSheet('delete');
					}}
				/>
			</ListGroup>

			<View style={styles.footer}>
				<Logo size={28} />
				<AppText variant="small" center color={colors.ink.subtle}>
					{t('account.oneNumber')}
				</AppText>
			</View>

			<BottomSheet
				visible={sheet === 'lang'}
				onClose={() => setSheet(null)}
				title={t('account.language')}>
				{(['ur', 'en'] as Lang[]).map((l) => (
					<Pressable
						key={l}
						accessibilityRole="radio"
						accessibilityState={{ selected: lang === l }}
						onPress={() => {
							setSheet(null);
							void changeLang(l);
						}}
						style={[styles.langOption, lang === l && styles.langOptionOn]}>
						<AppText weight="semibold" style={styles.flex}>
							{l === 'ur' ? 'اردو' : 'English'}
						</AppText>
						<Ionicons
							name={lang === l ? 'radio-button-on' : 'radio-button-off'}
							size={22}
							color={lang === l ? colors.brand[600] : colors.ink.subtle}
						/>
					</Pressable>
				))}
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'delete'}
				onClose={() => setSheet(null)}
				title={t('account.deleteTitle')}>
				<AppText color={colors.ink.muted}>{t('account.deleteBody')}</AppText>
				<TextField
					label={t('account.deleteType')}
					value={typed}
					onChangeText={setTyped}
					autoCapitalize="characters"
				/>
				<PasswordField
					testID="delete-password"
					label={t('account.deletePassword')}
					value={deletePassword}
					onChangeText={setDeletePassword}
				/>
				{deleteError ? <Notice tone="problem">{deleteError}</Notice> : null}
				<Button
					kind="danger"
					icon="trash"
					title={t('account.deleteConfirm')}
					disabled={typed.trim().toUpperCase() !== 'DELETE' || deletePassword.length === 0}
					loading={busy}
					onPress={() => void deleteAccount()}
				/>
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	placeholder: { alignItems: 'center', paddingVertical: space[8], gap: space[4] },
	placeholderIcon: {
		width: 72,
		height: 72,
		borderRadius: radius.full,
		alignItems: 'center',
		justifyContent: 'center',
	},
	badge: {
		alignSelf: 'flex-start',
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[1],
		paddingHorizontal: space[3],
		paddingVertical: space[1],
		borderRadius: radius.full,
	},
	ltr: { writingDirection: 'ltr' },
	profile: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[4],
		padding: space[4],
		borderRadius: radius.card,
		borderWidth: 1,
		borderColor: colors.surface.line,
		backgroundColor: colors.surface.DEFAULT,
	},
	phoneRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	typeRow: { flexDirection: 'row', marginTop: space[2] },
	pill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 99,
	},
	pillAction: { backgroundColor: colors.brand[600] },
	footer: { alignItems: 'center', gap: space[2], paddingTop: space[2], opacity: 0.85 },
	langOption: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		borderRadius: radius.control,
		borderWidth: 1,
		borderColor: colors.surface.control,
	},
	langOptionOn: { borderColor: colors.brand[600], backgroundColor: colors.brand[50] },
});
