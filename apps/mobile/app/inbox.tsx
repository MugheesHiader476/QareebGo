/** Notifications inbox (task 3.5): every push also lands here, so nothing is lost in Expo Go. */
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import { AppText, Button, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { useSession } from '@/state/session';
import { colors, radius, space } from '@/theme';

export default function InboxScreen() {
	const { t, lang } = useLang();
	const mode = useSession((s) => s.prefs.mode);
	const inbox = useInfiniteQuery({
		queryKey: ORDER_KEYS.inbox,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.notifications.list(pageParam),
		getNextPageParam: (last) => last.nextCursor ?? undefined,
	});
	const readAll = useMutation({
		mutationFn: () => api.notifications.readAll(),
		onSuccess: () => invalidateOrder(),
	});
	const items = inbox.data?.pages.flatMap((p) => p.items) ?? [];
	const unread = inbox.data?.pages[0]?.unread ?? 0;

	const open = (n: (typeof items)[number]) => {
		if (!n.readAt) void api.notifications.read(n.id).then(() => invalidateOrder());
		const orderId = typeof n.data?.orderId === 'string' ? n.data.orderId : null;
		if (!orderId) return;
		if (n.type.endsWith('Shop') && mode === 'shop')
			router.push({ pathname: '/shop-order/[id]', params: { id: orderId } });
		else if (n.type.endsWith('Buyer'))
			router.push({ pathname: '/order/[id]', params: { id: orderId } });
	};

	return (
		<Screen>
			<Header title={t('inbox.title')} onBack={() => router.back()} />
			{unread > 0 ? (
				<Button
					compact
					kind="secondary"
					icon="checkmark-done"
					title={t('inbox.readAll')}
					loading={readAll.isPending}
					onPress={() => readAll.mutate()}
				/>
			) : null}
			{inbox.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{inbox.isError ? <Notice tone="problem">{errorMessage(t, inbox.error)}</Notice> : null}
			{inbox.data && items.length === 0 ? (
				<AppText center color={colors.ink.muted}>
					{t('inbox.empty')}
				</AppText>
			) : null}
			{items.map((n) => (
				<Pressable
					key={n.id}
					accessibilityRole="button"
					onPress={() => open(n)}
					style={[styles.row, !n.readAt && styles.unread]}>
					{!n.readAt ? <View style={styles.dot} /> : null}
					<View style={styles.flex}>
						<AppText weight={n.readAt ? 'regular' : 'bold'}>{n.title}</AppText>
						<AppText color={colors.ink.muted}>{n.body}</AppText>
						<AppText variant="small" color={colors.ink.subtle}>
							{formatWhen(n.createdAt, lang)}
						</AppText>
					</View>
				</Pressable>
			))}
			{inbox.hasNextPage ? (
				<Button
					kind="secondary"
					title={t('browse.loadMore')}
					loading={inbox.isFetchingNextPage}
					onPress={() => void inbox.fetchNextPage()}
				/>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1, gap: space[1] },
	row: {
		flexDirection: 'row',
		gap: space[3],
		padding: space[3],
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: colors.surface.line,
	},
	unread: { backgroundColor: colors.surface.tint },
	dot: { width: 10, height: 10, borderRadius: 5, marginTop: 8, backgroundColor: colors.brand[600] },
});
