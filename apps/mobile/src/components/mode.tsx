/** Mode shells (Buyer / My Shop / Rider): tabs, placeholders, account screen, mode switcher. */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Lang } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, router, Tabs } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api, APP_VERSION, clearLocalData } from '@/api';
import { errorMessage, useLang } from '@/i18n';
import { useSession, type Mode } from '@/state/session';
import { colors, radius, space, touch, typeStyle } from '@/theme';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Chip,
	Header,
	Notice,
	Screen,
	TextField,
	type IconName,
} from './ui';

export const MODE_COLOR: Record<Mode, string> = {
	buyer: colors.mode.buyer,
	shop: colors.mode.shop,
	rider: colors.mode.rider,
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
				tabBarLabelStyle: { ...typeStyle('small', lang, 'semibold'), lineHeight: undefined },
				tabBarStyle: { minHeight: 64, paddingTop: space[1], direction: rtl ? 'rtl' : 'ltr' },
			}}>
			{tabs.map((tab) => (
				<Tabs.Screen
					key={tab.name}
					name={tab.name}
					options={{
						title: t(tab.titleKey),
						tabBarIcon: ({ color, size }) => (
							<Ionicons name={tab.icon} color={String(color)} size={size} />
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
		<View style={[styles.badge, { backgroundColor: MODE_COLOR[mode] }]}>
			<AppText variant="small" weight="semibold" color={colors.ink.inverse}>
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
	const [sheet, setSheet] = useState<'shop' | 'rider' | 'delete' | null>(null);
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

	return (
		<Screen>
			<ModeBadge mode={mode} />
			<Header title={t('account.title')} />
			<Card>
				<AppText variant="heading">{user?.fullName ?? '—'}</AppText>
				<AppText color={colors.ink.muted}>
					{t('account.phone')}: <AppText color={colors.ink.strong}>{user?.phone ?? ''}</AppText>
				</AppText>
			</Card>

			<Card>
				<AppText variant="label">{t('account.language')}</AppText>
				<View style={styles.row}>
					<Chip label="اردو" selected={lang === 'ur'} onPress={() => void changeLang('ur')} />
					<Chip label="English" selected={lang === 'en'} onPress={() => void changeLang('en')} />
				</View>
			</Card>

			<Card>
				<AppText variant="label">{t('account.modes')}</AppText>
				{(['buyer', 'shop', 'rider'] as Mode[]).map((m) => (
					<Pressable
						key={m}
						testID={`mode-${m}`}
						accessibilityRole="button"
						onPress={() =>
							hasRole(m) ? void switchTo(m) : setSheet(m === 'shop' ? 'shop' : 'rider')
						}
						style={[
							styles.modeRow,
							m === mode && { borderColor: MODE_COLOR[m], backgroundColor: colors.surface.soft },
						]}>
						<Ionicons name={MODE_ICON[m]} size={24} color={MODE_COLOR[m]} />
						<AppText weight="semibold" style={styles.flex}>
							{t(`modes.${m}`)}
						</AppText>
						{m === mode ? (
							<AppText variant="small" color={MODE_COLOR[m]}>
								{t('modes.current')}
							</AppText>
						) : null}
					</Pressable>
				))}
			</Card>

			<Button
				testID="open-inbox"
				kind="secondary"
				icon="notifications"
				title={t('account.notifications')}
				onPress={() => router.push('/inbox')}
			/>
			<Button
				kind="secondary"
				icon="color-palette"
				title={t('account.designKit')}
				onPress={() => router.push('/kit')}
			/>
			<Button
				kind="danger"
				icon="log-out"
				title={t('account.logout')}
				loading={busy}
				onPress={() => void logout()}
				testID="logout"
			/>
			<Button
				testID="delete-account"
				kind="ghost"
				icon="trash"
				title={t('account.deleteAccount')}
				onPress={() => {
					setTyped('');
					setDeleteError(null);
					setSheet('delete');
				}}
			/>
			<AppText variant="small" center color={colors.ink.muted}>
				{t('account.version', { version: APP_VERSION })}
			</AppText>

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
		paddingHorizontal: space[3],
		paddingVertical: space[1],
		borderRadius: radius.full,
	},
	modeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.primary,
		paddingHorizontal: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
});
