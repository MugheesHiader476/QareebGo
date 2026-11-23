/** Mode shells (Buyer / My Shop / Rider): tabs, placeholders, account screen, mode switcher. */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Lang } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, router, Tabs } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { api, APP_VERSION, clearLocalData } from '@/api';

/** Public pages (privacy, terms, support) — EXPO_PUBLIC_WEB_URL, e.g. https://qareebgo.pk. */
const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/$/, '');
import { errorMessage, useLang } from '@/i18n';
import { useSession, type Mode } from '@/state/session';
import { colors, radius, shadow, space, touch, typeStyle } from '@/theme';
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

export type TabDef = { name: string; titleKey: string; icon: IconName };

/** Bottom tabs for one mode, in the mode's colour. Logged-out users go back to the start. */
export function ModeTabs({ mode, tabs }: { mode: Mode; tabs: TabDef[] }) {
	const { t, lang, rtl } = useLang();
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
					fontSize: 12,
					lineHeight: undefined,
				},
				tabBarStyle: {
					minHeight: 66,
					paddingTop: space[2],
					backgroundColor: colors.surface.DEFAULT,
					borderTopWidth: 0,
					elevation: 12,
					shadowColor: '#06302d',
					shadowOpacity: 0.08,
					shadowRadius: 16,
					shadowOffset: { width: 0, height: -4 },
					direction: rtl ? 'rtl' : 'ltr',
				},
			}}>
			{tabs.map((tab) => (
				<Tabs.Screen
					key={tab.name}
					name={tab.name}
					options={{
						title: t(tab.titleKey),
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

const MODE_HOME: Record<Mode, '/buyer/home' | '/shop/orders' | '/rider/jobs'> = {
	buyer: '/buyer/home',
	shop: '/shop/orders',
	rider: '/rider/jobs',
};
const MODE_ICON: Record<Mode, IconName> = { buyer: 'basket', shop: 'storefront', rider: 'bicycle' };

/** Account tab, shared by all modes: language, mode switcher, design kit, log out. */
export function AccountScreen({ mode }: { mode: Mode }) {
	const { t, lang } = useLang();
	const user = useSession((s) => s.user);
	const setLang = useSession((s) => s.setLang);
	const setMode = useSession((s) => s.setMode);
	const signedOut = useSession((s) => s.signedOut);
	const queryClient = useQueryClient();
	const [sheet, setSheet] = useState<'shop' | 'rider' | 'delete' | 'lang' | null>(null);
	const [typed, setTyped] = useState('');
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const changeLang = async (next: Lang) => {
		await setLang(next);
		api.me
			.update({ preferredLang: next })
			.then((me) => queryClient.setQueryData(['me'], me))
			.catch(() => undefined);
	};

	const switchTo = async (next: Mode) => {
		await setMode(next);
		router.replace(MODE_HOME[next]);
	};

	const hasRole = (m: Mode) =>
		m === 'buyer' ||
		(m === 'shop' ? user?.roles.includes('SHOP_OWNER') : user?.roles.includes('RIDER'));

	const logout = async () => {
		setBusy(true);
		await api.auth.logout();
		await clearLocalData();
		await signedOut();
		router.replace('/');
	};

	const deleteAccount = async () => {
		setBusy(true);
		setDeleteError(null);
		try {
			await api.me.deleteAccount();
			await clearLocalData();
			await signedOut();
			router.replace('/');
		} catch (e) {
			setDeleteError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const roles = (['shop', 'rider'] as Mode[]).filter((m) => hasRole(m));

	return (
		<Screen>
			<Header title={t('account.title')} />

			<View style={[styles.profile, shadow.raised]}>
				<View style={[styles.profileBand, { backgroundColor: MODE_COLOR[mode] }]} />
				<View style={styles.profileBody}>
					<View style={styles.avatarRing}>
						<Avatar name={user?.fullName} size={76} color={MODE_COLOR[mode]} />
					</View>
					<AppText variant="heading" center color={colors.ink.strong}>
						{user?.fullName ?? '—'}
					</AppText>
					<View style={styles.phoneRow}>
						<Ionicons name="call-outline" size={14} color={colors.ink.muted} />
						<AppText variant="small" color={colors.ink.muted} style={styles.ltr}>
							{user?.phone ?? ''}
						</AppText>
					</View>
					<View style={styles.roleRow}>
						<ModeBadge mode="buyer" />
						{roles.map((m) => (
							<ModeBadge key={m} mode={m} />
						))}
					</View>
				</View>
			</View>

			<AppText variant="small" weight="semibold" color={colors.ink.muted} style={styles.groupTitle}>
				{t('modes.switchTitle')}
			</AppText>
			<View style={styles.modeGrid}>
				{(['buyer', 'shop', 'rider'] as Mode[]).map((m) => {
					const active = m === mode;
					return (
						<Pressable
							key={m}
							testID={`mode-${m}`}
							accessibilityRole="button"
							accessibilityState={{ selected: active }}
							onPress={() =>
								active
									? undefined
									: hasRole(m)
										? void switchTo(m)
										: setSheet(m === 'shop' ? 'shop' : 'rider')
							}
							style={({ pressed }) => [
								styles.modeTile,
								shadow.card,
								active && { borderColor: MODE_COLOR[m], backgroundColor: `${MODE_COLOR[m]}0F` },
								pressed && { opacity: 0.85 },
							]}>
							<View
								style={[
									styles.modeIcon,
									{ backgroundColor: active ? MODE_COLOR[m] : `${MODE_COLOR[m]}1A` },
								]}>
								<Ionicons
									name={MODE_ICON[m]}
									size={22}
									color={active ? colors.ink.inverse : MODE_COLOR[m]}
								/>
							</View>
							<AppText
								variant="small"
								weight="bold"
								center
								color={colors.ink.strong}
								numberOfLines={1}>
								{t(`modes.${m}`)}
							</AppText>
							<AppText
								variant="small"
								center
								color={active ? MODE_COLOR[m] : colors.ink.subtle}
								numberOfLines={1}>
								{active ? t('modes.current') : hasRole(m) ? t('account.switch') : t('account.join')}
							</AppText>
						</Pressable>
					);
				})}
			</View>

			<ListGroup title={t('account.settings')}>
				<ListRow
					testID="open-inbox"
					icon="notifications-outline"
					title={t('account.notifications')}
					onPress={() => router.push('/inbox')}
				/>
				<ListRow
					icon="location-outline"
					title={t('account.addresses')}
					onPress={() => router.push('/onboarding/location')}
				/>
				<ListRow
					icon="language-outline"
					title={t('account.language')}
					value={lang === 'ur' ? 'اردو' : 'English'}
					onPress={() => setSheet('lang')}
					last
				/>
			</ListGroup>

			{WEB_URL || __DEV__ ? (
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
								last={!__DEV__}
							/>
						</>
					) : null}
					{__DEV__ ? (
						<ListRow
							icon="color-palette-outline"
							title={t('account.designKit')}
							onPress={() => router.push('/kit')}
							last
						/>
					) : null}
				</ListGroup>
			) : null}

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
						setDeleteError(null);
						setSheet('delete');
					}}
				/>
			</ListGroup>

			<View style={styles.footer}>
				<Logo size={28} />
				<AppText variant="small" center color={colors.ink.subtle}>
					{`QareebGo · ${t('account.version', { version: APP_VERSION })}`}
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
				{deleteError ? <Notice tone="problem">{deleteError}</Notice> : null}
				<Button
					kind="danger"
					icon="trash"
					title={t('account.deleteConfirm')}
					disabled={typed.trim().toUpperCase() !== 'DELETE'}
					loading={busy}
					onPress={() => void deleteAccount()}
				/>
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'shop' || sheet === 'rider'}
				onClose={() => setSheet(null)}
				title={t(sheet === 'shop' ? 'account.openShop' : 'account.becomeRider')}>
				<AppText color={colors.ink.muted}>
					{t(sheet === 'shop' ? 'account.openShopBody' : 'account.becomeRiderBody')}
				</AppText>
				{sheet === 'shop' ? (
					<Button
						testID="open-shop"
						icon="storefront"
						title={t('account.openShop')}
						onPress={() => {
							setSheet(null);
							router.push('/shop-onboarding');
						}}
					/>
				) : null}
				{sheet === 'rider' ? (
					<Button
						testID="become-rider"
						icon="bicycle"
						title={t('account.becomeRider')}
						onPress={() => {
							setSheet(null);
							router.push('/rider-onboarding');
						}}
					/>
				) : null}
				<Button title={t('common.done')} onPress={() => setSheet(null)} />
			</BottomSheet>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: { flexDirection: 'row', gap: space[2] },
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
		backgroundColor: colors.surface.DEFAULT,
		borderRadius: 22,
		overflow: 'hidden',
	},
	profileBand: { height: 72, opacity: 0.92 },
	profileBody: { alignItems: 'center', gap: space[1], paddingBottom: space[5], marginTop: -42 },
	avatarRing: {
		padding: 4,
		borderRadius: 999,
		backgroundColor: colors.surface.DEFAULT,
		marginBottom: space[2],
	},
	phoneRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
	roleRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: space[2],
		marginTop: space[3],
	},
	groupTitle: {
		paddingHorizontal: space[2],
		textTransform: 'uppercase',
		letterSpacing: 0.6,
		marginBottom: -space[2],
	},
	modeGrid: { flexDirection: 'row', gap: space[3] },
	modeTile: {
		flex: 1,
		alignItems: 'center',
		gap: space[1],
		paddingVertical: space[4],
		paddingHorizontal: space[2],
		borderRadius: 18,
		borderWidth: 1.5,
		borderColor: 'transparent',
		backgroundColor: colors.surface.DEFAULT,
	},
	modeIcon: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: space[1],
	},
	footer: { alignItems: 'center', gap: space[2], paddingTop: space[2], opacity: 0.8 },
	langOption: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		borderRadius: 14,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	langOptionOn: { borderColor: colors.brand[600], backgroundColor: colors.brand[50] },
});
