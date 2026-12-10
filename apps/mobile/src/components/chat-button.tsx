/** "Chat with the shop / buyer" row on an order, with the unread count (D-084). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';
import { AppText } from './ui';

export function ChatButton({
	orderId,
	as,
	unread = 0,
}: {
	orderId: string;
	as: 'buyer' | 'shop';
	unread?: number;
}) {
	const { t, rtl } = useLang();
	return (
		<Pressable
			testID="open-chat"
			accessibilityRole="button"
			onPress={() => router.push({ pathname: '/chat/[orderId]', params: { orderId, as } })}
			style={({ pressed }) => [styles.row, pressed && { opacity: 0.88 }]}>
			<View style={styles.icon}>
				<Ionicons name="chatbubbles-outline" size={22} color={colors.brand[700]} />
				{unread > 0 ? (
					<View style={styles.badge}>
						<AppText
							variant="small"
							weight="bold"
							color={colors.ink.inverse}
							style={styles.badgeText}>
							{unread > 9 ? '9+' : String(unread)}
						</AppText>
					</View>
				) : null}
			</View>
			<View style={styles.flex}>
				<AppText weight="bold" color={colors.ink.strong}>
					{as === 'buyer' ? t('chat.withShop') : t('chat.withBuyer')}
				</AppText>
				<AppText variant="small" color={colors.ink.muted}>
					{unread > 0 ? t('chat.unread', { count: unread }) : t('chat.hint')}
				</AppText>
			</View>
			<Ionicons
				name={rtl ? 'chevron-back' : 'chevron-forward'}
				size={18}
				color={colors.ink.subtle}
			/>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		padding: space[4],
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	icon: {
		width: 44,
		height: 44,
		borderRadius: radius.card,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	badge: {
		position: 'absolute',
		top: -4,
		right: -4,
		minWidth: 20,
		height: 20,
		paddingHorizontal: 4,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.status.problem.fg,
		borderWidth: 2,
		borderColor: colors.surface.DEFAULT,
	},
	badgeText: { fontSize: 11, lineHeight: 14 },
});
