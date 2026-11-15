/** Step 1: two huge buttons, اردو / English (docs/plan/10 §3.1). */
import type { Lang } from '@qareebgo/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Logo, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors, radius, shadow, space } from '@/theme';

const OPTIONS: { lang: Lang; label: string; hint: string }[] = [
	{ lang: 'ur', label: 'اردو', hint: 'Urdu' },
	{ lang: 'en', label: 'English', hint: 'انگریزی' },
];

export default function LanguageScreen() {
	const { t } = useLang();
	const setLang = useSession((s) => s.setLang);

	const choose = async (lang: Lang) => {
		await setLang(lang);
		router.replace('/');
	};

	return (
		<Screen style={styles.center}>
			<Logo size={96} />
			<AppText variant="title" center color={colors.ink.strong}>
				{t('language.title')}
			</AppText>
			<AppText center color={colors.ink.muted}>
				{t('language.subtitle')}
			</AppText>
			<View style={styles.options}>
				{OPTIONS.map((option) => (
					<Pressable
						key={option.lang}
						testID={`lang-${option.lang}`}
						accessibilityRole="button"
						onPress={() => void choose(option.lang)}
						style={({ pressed }) => [styles.option, shadow.card, pressed && styles.pressed]}>
						<AppText variant="title" center color={colors.brand[700]}>
							{option.label}
						</AppText>
						<AppText variant="small" center color={colors.ink.muted}>
							{option.hint}
						</AppText>
					</Pressable>
				))}
			</View>
		</Screen>
	);
}

const styles = StyleSheet.create({
	center: { justifyContent: 'center' },
	options: { gap: space[4], marginTop: space[4] },
	option: {
		minHeight: 96,
		justifyContent: 'center',
		borderRadius: radius.xl,
		borderWidth: 2,
		borderColor: colors.brand[300],
		backgroundColor: colors.brand[50],
	},
	pressed: { borderColor: colors.brand[600] },
});
