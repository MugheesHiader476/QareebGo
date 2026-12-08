/**
 * "Save your recovery code" — shown ONCE after sign-up, a password reset or setting the first
 * password (D-089). Screenshots are blocked while it is on screen (FLAG_SECURE). The code is held in
 * memory only (src/onboarding/recovery-code.ts); leaving the screen loses it for good.
 */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { NoScreenshots } from '@/components/no-screenshots';
import { AppText, Button, Header, Notice, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { takeRecoveryCode } from '@/onboarding/recovery-code';
import { colors, space } from '@/theme';

export default function RecoveryCodeScreen() {
	const { t } = useLang();
	const { next } = useLocalSearchParams<{ next?: string }>();
	const [code] = useState(takeRecoveryCode);
	const [saved, setSaved] = useState(false);
	const leave = () => (next === 'back' && router.canGoBack() ? router.back() : router.replace('/'));

	// Nothing to show (e.g. the app restarted): never navigate during render — redirect declaratively.
	if (!code) return <Redirect href="/" />;
	return (
		<Screen>
			<NoScreenshots tag="recovery-code" />
			<Header title={t('recovery.title')} subtitle={t('recovery.body')} />
			<View style={styles.codeBox} testID="recovery-code">
				<AppText variant="title" weight="bold" center style={styles.code}>
					{code}
				</AppText>
			</View>
			<Notice tone="problem">{t('recovery.warning')}</Notice>
			<Pressable
				accessibilityRole="checkbox"
				accessibilityState={{ checked: saved }}
				testID="recovery-saved"
				onPress={() => setSaved((s) => !s)}
				style={styles.check}>
				<Ionicons
					name={saved ? 'checkbox' : 'square-outline'}
					size={24}
					color={saved ? colors.brand[700] : colors.ink.muted}
				/>
				<AppText weight="semibold" style={styles.flex}>
					{t('recovery.saved')}
				</AppText>
			</Pressable>
			<Button
				testID="recovery-continue"
				title={t('recovery.continue')}
				icon="arrow-forward"
				disabled={!saved}
				onPress={leave}
			/>
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	codeBox: {
		paddingVertical: space[5],
		borderRadius: 16,
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: colors.brand[600],
		backgroundColor: colors.surface.DEFAULT,
	},
	code: { direction: 'ltr', letterSpacing: 2, fontVariant: ['tabular-nums'] },
	check: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48 },
});
