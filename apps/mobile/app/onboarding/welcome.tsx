/**
 * Welcome (D-082): who are you here as — buyer, shop owner or rider? One phone number = one
 * account, so the choice decides which part of the app this number opens into.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Lang } from '@qareebgo/shared';
import { router } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Logo, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { ACCOUNT_CHOICES } from '@/onboarding/account-types';
import { useSession, type Mode } from '@/state/session';
import { colors, radius, space } from '@/theme';

const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/$/, '');

export default function WelcomeScreen() {
	const { t, lang, rtl } = useLang();
	const setMode = useSession((s) => s.setMode);
	const setLang = useSession((s) => s.setLang);
	const last = useSession((s) => s.prefs.mode);

	const choose = async (mode: Mode) => {
		await setMode(mode);
		router.push('/onboarding/phone');
	};

	return (
		<Screen>
			<View style={styles.top}>
				<Logo size={40} />
				<View style={styles.lang}>
					{(['ur', 'en'] as Lang[]).map((l) => (
						<Pressable
							key={l}
							accessibilityRole="button"
							accessibilityState={{ selected: lang === l }}
							onPress={() => void setLang(l)}
							style={[styles.langOption, lang === l && styles.langOn]}>
							<AppText
								variant="small"
								weight="bold"
								color={lang === l ? colors.ink.inverse : colors.ink.muted}>
								{l === 'ur' ? 'اردو' : 'EN'}
							</AppText>
						</Pressable>
					))}
				</View>
			</View>

			<View style={styles.hero}>
				<AppText variant="title" color={colors.ink.inverse} style={styles.heroTitle}>
					{t('welcome.title')}
				</AppText>
				<AppText color={colors.deep.muted}>{t('welcome.subtitle')}</AppText>
				<View style={styles.heroIcons}>
					{ACCOUNT_CHOICES.map((c) => (
						<View key={c.mode} style={styles.heroIcon}>
							<Ionicons name={c.icon} size={20} color={colors.ink.inverse} />
						</View>
					))}
				</View>
			</View>

			<AppText variant="heading" color={colors.ink.strong}>
				{t('welcome.question')}
			</AppText>
			{ACCOUNT_CHOICES.map((c) => (
				<Pressable
					key={c.mode}
					testID={`welcome-${c.mode}`}
					accessibilityRole="button"
					onPress={() => void choose(c.mode)}
					style={({ pressed }) => [
						styles.card,
						last === c.mode && styles.cardLast,
						pressed && styles.pressed,
					]}>
					<View style={styles.icon}>
						<Ionicons name={c.icon} size={26} color={colors.brand[700]} />
					</View>
					<View style={styles.flex}>
						<AppText weight="bold" color={colors.ink.strong}>
							{t(`welcome.${c.mode}.title`)}
						</AppText>
						<AppText variant="small" color={colors.ink.muted}>
							{t(`welcome.${c.mode}.body`)}
						</AppText>
					</View>
					<Ionicons
						name={rtl ? 'chevron-back' : 'chevron-forward'}
						size={20}
						color={colors.ink.muted}
					/>
				</Pressable>
			))}

			<View style={styles.rule}>
				<Ionicons name="information-circle-outline" size={18} color={colors.ink.muted} />
				<AppText variant="small" color={colors.ink.muted} style={styles.flex}>
					{t('welcome.oneNumber')}
				</AppText>
			</View>
			<AppText variant="small" center color={colors.ink.subtle}>
				{t('welcome.agree')}
				{WEB_URL ? (
					<>
						{' '}
						<AppText
							variant="small"
							weight="semibold"
							color={colors.brand[700]}
							onPress={() => void Linking.openURL(`${WEB_URL}/terms`)}>
							{t('account.terms')}
						</AppText>
						{' · '}
						<AppText
							variant="small"
							weight="semibold"
							color={colors.brand[700]}
							onPress={() => void Linking.openURL(`${WEB_URL}/privacy`)}>
							{t('account.privacy')}
						</AppText>
					</>
				) : null}
			</AppText>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	lang: {
		flexDirection: 'row',
		padding: 3,
		gap: 2,
		borderRadius: 99,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.lineStrong,
	},
	langOption: {
		minWidth: 48,
		minHeight: 48,
		paddingHorizontal: space[3],
		borderRadius: 99,
		alignItems: 'center',
		justifyContent: 'center',
	},
	langOn: { backgroundColor: colors.deep.DEFAULT },
	hero: {
		gap: space[2],
		padding: space[5],
		borderRadius: 24,
		backgroundColor: colors.deep.DEFAULT,
	},
	heroTitle: { fontSize: 30, lineHeight: 40 },
	heroIcons: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
	heroIcon: {
		width: 40,
		height: 40,
		borderRadius: radius.card,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(255,255,255,0.16)',
	},
	card: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[4],
		padding: space[4],
		borderRadius: radius.card,
		borderWidth: 1.5,
		borderColor: 'transparent',
		backgroundColor: colors.surface.DEFAULT,
	},
	cardLast: { borderColor: colors.brand[300] },
	pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
	icon: {
		width: 52,
		height: 52,
		borderRadius: 16,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	rule: {
		flexDirection: 'row',
		gap: space[2],
		padding: space[3],
		borderRadius: 14,
		backgroundColor: colors.surface.DEFAULT,
	},
});
