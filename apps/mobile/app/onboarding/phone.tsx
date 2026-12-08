/**
 * Step 2: phone number + password (D-089 — no SMS). "Log in" or "New account" for the account type
 * chosen on the welcome screen (D-082: one number = one account type). The number is normalised
 * silently (spaces, 0 / +92 / 0092, Urdu digits).
 */
import { type AccountType, normalisePkMobile, passwordSchema } from '@qareebgo/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AppText, Button, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ICON_OF } from '@/onboarding/account-types';
import { PasswordField } from '@/onboarding/password-field';
import { holdRecoveryCode } from '@/onboarding/recovery-code';
import { deviceInfo, useSignedIn } from '@/onboarding/use-signed-in';
import { ACCOUNT_TYPE_OF, MODE_OF, useSession, type Mode } from '@/state/session';
import { colors, space } from '@/theme';

type Tab = 'login' | 'register';

export default function PhonePasswordScreen() {
	const { t } = useLang();
	const mode = useSession((s) => s.prefs.mode);
	const setMode = useSession((s) => s.setMode);
	const done = useSignedIn();
	const [tab, setTab] = useState<Tab>('login');
	const [digits, setDigits] = useState('');
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [taken, setTaken] = useState(false);
	const [registeredAs, setRegisteredAs] = useState<Mode | null>(null);
	const [busy, setBusy] = useState(false);

	const phone = normalisePkMobile(digits); // 0300…, 300…, Urdu digits → +92…
	const back = () => (router.canGoBack() ? router.back() : router.replace('/onboarding/welcome'));

	const login = async (as: Mode = mode) => {
		const result = await api.auth.login({
			phone: phone as string,
			password,
			accountType: ACCOUNT_TYPE_OF[as],
			device: deviceInfo(),
		});
		await done(result);
		router.replace('/');
	};

	const register = async () => {
		if (!passwordSchema.safeParse(password).success) return setError(t('auth.passwordInvalid'));
		if (password !== confirm) return setError(t('auth.mismatch'));
		const result = await api.auth.register({
			phone: phone as string,
			password,
			accountType: ACCOUNT_TYPE_OF[mode],
			device: deviceInfo(),
		});
		holdRecoveryCode(result.recoveryCode);
		await done(result);
		router.replace('/onboarding/recovery-code');
	};

	const submit = async (as?: Mode) => {
		if (!phone) return setError(t('auth.phoneInvalid'));
		if (!password) return setError(t('auth.passwordInvalid'));
		setBusy(true);
		setError(null);
		setTaken(false);
		setRegisteredAs(null);
		try {
			await (tab === 'login' ? login(as) : register());
		} catch (e) {
			const err = e as { code?: string; details?: { registeredAs?: AccountType } };
			if (err.code === 'ACCOUNT_TYPE_MISMATCH' && err.details?.registeredAs) {
				// The password was right: offer the type this number already has.
				setRegisteredAs(MODE_OF[err.details.registeredAs]);
			} else {
				if (err.code === 'PHONE_TAKEN') setTaken(true);
				setError(errorMessage(t, e));
			}
		} finally {
			setBusy(false);
		}
	};

	const continueAs = async (next: Mode) => {
		await setMode(next);
		await submit(next);
	};

	return (
		<Screen>
			<Header
				title={t(tab === 'login' ? 'auth.loginTitle' : 'auth.registerTitle')}
				subtitle={t('auth.subtitle')}
				onBack={back}
			/>
			<Pressable accessibilityRole="button" onPress={back} style={styles.as}>
				<Ionicons name={ICON_OF[mode]} size={18} color={colors.brand[700]} />
				<AppText variant="small" weight="semibold" color={colors.ink.strong} style={styles.flex}>
					{t('auth.as', { type: t(`welcome.${mode}.title`) })}
				</AppText>
				<AppText variant="small" weight="bold" color={colors.brand[700]}>
					{t('auth.changeType')}
				</AppText>
			</Pressable>

			<View style={styles.tabs} accessibilityRole="tablist">
				{(['login', 'register'] as const).map((key) => (
					<Pressable
						key={key}
						testID={`tab-${key}`}
						accessibilityRole="tab"
						accessibilityState={{ selected: tab === key }}
						onPress={() => {
							setTab(key);
							setError(null);
							setTaken(false);
						}}
						style={[styles.tab, tab === key ? styles.tabOn : null]}>
						<AppText
							weight="semibold"
							center
							color={tab === key ? colors.brand[700] : colors.ink.muted}>
							{t(key === 'login' ? 'auth.loginTab' : 'auth.registerTab')}
						</AppText>
					</Pressable>
				))}
			</View>

			<TextField
				testID="phone-input"
				label={t('auth.phoneLabel')}
				prefix="+92"
				value={digits}
				onChangeText={(v) => setDigits(v.replace(/[^0-9۰-۹]/g, '').slice(0, 11))}
				placeholder={t('auth.phonePlaceholder')}
				keyboardType="number-pad"
				autoComplete="tel"
				textContentType="telephoneNumber"
				maxLength={11}
			/>
			<PasswordField
				testID="password-input"
				label={t('auth.passwordLabel')}
				value={password}
				onChangeText={setPassword}
				isNew={tab === 'register'}
				onSubmitEditing={tab === 'login' ? () => void submit() : undefined}
			/>
			{tab === 'register' ? (
				<>
					<PasswordField
						testID="confirm-input"
						label={t('auth.confirmLabel')}
						value={confirm}
						onChangeText={setConfirm}
						isNew
						onSubmitEditing={() => void submit()}
					/>
					<AppText variant="small" color={colors.ink.muted}>
						{t('auth.passwordHint')}
					</AppText>
				</>
			) : null}

			{error ? <Notice tone="problem">{error}</Notice> : null}
			{taken ? (
				<Button kind="secondary" title={t('auth.loginInstead')} onPress={() => setTab('login')} />
			) : null}
			{registeredAs ? (
				<View style={styles.mismatch}>
					<Notice tone="info">
						{t('auth.registeredAs', {
							type: t(`welcome.${registeredAs}.title`),
							chosen: t(`welcome.${mode}.title`),
						})}
					</Notice>
					<Button
						testID="continue-as"
						icon={ICON_OF[registeredAs]}
						title={t('auth.continueAs', { type: t(`welcome.${registeredAs}.title`) })}
						loading={busy}
						onPress={() => void continueAs(registeredAs)}
					/>
					<Button
						kind="secondary"
						icon="call-outline"
						title={t('auth.otherNumber')}
						onPress={() => {
							setRegisteredAs(null);
							setDigits('');
							setPassword('');
						}}
					/>
				</View>
			) : null}

			<Button
				testID="submit-auth"
				title={t(tab === 'login' ? 'auth.login' : 'auth.register')}
				icon={tab === 'login' ? 'log-in-outline' : 'person-add-outline'}
				loading={busy}
				onPress={() => void submit()}
			/>
			{tab === 'login' ? (
				<Pressable
					accessibilityRole="button"
					testID="forgot-password"
					style={styles.link}
					onPress={() =>
						router.push({ pathname: '/onboarding/forgot', params: phone ? { phone } : {} })
					}>
					<AppText center weight="semibold" color={colors.brand[700]}>
						{t('auth.forgot')}
					</AppText>
				</Pressable>
			) : null}
			<AppText variant="small" center color={colors.ink.muted}>
				{t('auth.note')}
			</AppText>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	as: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[2],
		minHeight: 48,
		paddingHorizontal: space[4],
		borderRadius: 14,
		backgroundColor: colors.surface.tint,
	},
	tabs: {
		flexDirection: 'row',
		borderRadius: 14,
		backgroundColor: colors.surface.tint,
		padding: space[1],
	},
	tab: { flex: 1, minHeight: 44, justifyContent: 'center', borderRadius: 10 },
	tabOn: { backgroundColor: colors.surface.DEFAULT },
	mismatch: { gap: space[3] },
	link: { minHeight: 48, justifyContent: 'center' },
});
