/** Password input with show / hide (passwords are never auto-saved to the clipboard or logs). */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, TextField } from '@/components/ui';
import { useLang } from '@/i18n';
import { colors, space } from '@/theme';

export function PasswordField(props: {
	testID?: string;
	label: string;
	value: string;
	onChangeText: (v: string) => void;
	isNew?: boolean;
	onSubmitEditing?: () => void;
}) {
	const { t } = useLang();
	const [shown, setShown] = useState(false);
	return (
		<View style={styles.wrap}>
			<TextField
				testID={props.testID}
				label={props.label}
				value={props.value}
				onChangeText={props.onChangeText}
				secureTextEntry={!shown}
				autoCapitalize="none"
				autoCorrect={false}
				autoComplete={props.isNew ? 'new-password' : 'current-password'}
				textContentType={props.isNew ? 'newPassword' : 'password'}
				maxLength={128}
				onSubmitEditing={props.onSubmitEditing}
			/>
			<Pressable
				accessibilityRole="button"
				onPress={() => setShown((s) => !s)}
				style={styles.toggle}>
				<AppText variant="small" weight="semibold" color={colors.brand[700]}>
					{shown ? t('auth.hide') : t('auth.show')}
				</AppText>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space[1] },
	toggle: {
		alignSelf: 'flex-end',
		minHeight: 48,
		minWidth: 48,
		justifyContent: 'center',
		alignItems: 'center',
	},
});
