/** Notifications — an activity feed: new first, each with what it is about and when. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { EmptyState, formatWhen } from '@/components/market';
import {
	AppText,
	Button,
	Divider,
	Header,
	Notice,
	Screen,
	SectionHeader,
	Skeleton,
	type IconName,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { useSession } from '@/state/session';
import { colors, radius, space } from '@/theme';

/** An icon that says what the notification is about, from its type name. */
function iconFor(type: string): IconName {
	const t = type.toLowerCase();
	if (t.includes('bill') || t.includes('payment')) return 'wallet-outline';
	if (t.includes('chat')) return 'chatbubble-ellipses-outline';
	if (t.includes('ticket') || t.includes('complain')) return 'chatbubbles-outline';
	if (t.includes('rider') || t.includes('delivery') || t.includes('job')) return 'bicycle-outline';
	if (t.includes('shop') && t.includes('verif')) return 'shield-checkmark-outline';
	if (t.includes('cancel') || t.includes('reject') || t.includes('fail'))
		return 'close-circle-outline';
	return 'receipt-outline';
}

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
	const fresh = items.filter((n) => !n.readAt);
	const earlier = items.filter((n) => n.readAt);

	const open = (n: (typeof items)[number]) => {
		if (!n.readAt) void api.notifications.read(n.id).then(() => invalidateOrder());
		if (n.type === 'lowStockShop' || n.type === 'soldOutShop') {
			router.push('/shop/products');
			return;
		}
		const orderId = typeof n.data?.orderId === 'string' ? n.data.orderId : null;
		if (!orderId) return;
		if (n.data?.chat) {
			router.push({
				pathname: '/chat/[orderId]',
				params: { orderId, as: n.data.as === 'shop' ? 'shop' : 'buyer' },
			});
			return;
		}
		if (n.type.endsWith('Shop') && mode === 'shop')
			router.push({ pathname: '/shop-order/[id]', params: { id: orderId } });
		else if (n.type.endsWith('Buyer'))
			router.push({ pathname: '/order/[id]', params: { id: orderId } });
	};

	const group = (list: typeof items) => (
		<View style={[styles.group]}>
			{list.map((n, i) => (
				<View key={n.id}>
					{i > 0 ? <Divider /> : null}
					<Pressable
						accessibilityRole="button"
						onPress={() => open(n)}
						style={({ pressed }) => [
							styles.row,
							pressed && { backgroundColor: colors.surface.soft },
						]}>
						<View style={[styles.icon, !n.readAt && styles.iconNew]}>
							<Ionicons
								name={iconFor(n.type)}
								size={20}
								color={n.readAt ? colors.ink.muted : colors.brand[700]}
							/>
						</View>
						<View style={styles.flex}>
							<AppText weight={n.readAt ? 'semibold' : 'bold'} color={colors.ink.strong}>
								{n.title}
							</AppText>
							<AppText variant="small" color={colors.ink.muted}>
								{n.body}
							</AppText>
							<AppText variant="small" color={colors.ink.subtle}>
								{formatWhen(n.createdAt, lang)}
							</AppText>
						</View>
						{!n.readAt ? <View style={styles.dot} /> : null}
					</Pressable>
				</View>
			))}
		</View>
	);

	return (
		<Screen>
			<Header
				title={t('inbox.title')}
				onBack={() => router.back()}
				right={
					unread > 0 ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => readAll.mutate()}
							disabled={readAll.isPending}
							hitSlop={8}
							style={styles.readAll}>
							<Ionicons name="checkmark-done" size={16} color={colors.brand[700]} />
							<AppText variant="small" weight="semibold" color={colors.brand[700]}>
								{t('inbox.readAll')}
							</AppText>
						</Pressable>
					) : undefined
				}
			/>
			{inbox.isPending ? <Skeleton rows={4} height={76} /> : null}
			{inbox.isError ? <Notice tone="problem">{errorMessage(t, inbox.error)}</Notice> : null}
			{inbox.data && items.length === 0 ? (
				<EmptyState icon="notifications-outline" title={t('inbox.empty')} />
			) : null}
			{fresh.length > 0 ? (
				<>
					<SectionHeader title={t('inbox.new')} />
					{group(fresh)}
				</>
			) : null}
			{earlier.length > 0 ? (
				<>
					<SectionHeader title={t('inbox.earlier')} />
					{group(earlier)}
				</>
			) : null}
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
	flex: { flex: 1, gap: 2 },
	group: {
		borderRadius: radius.card,
		backgroundColor: colors.surface.DEFAULT,
		borderWidth: 1,
		borderColor: colors.surface.line,
		overflow: 'hidden',
	},
	row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], padding: space[4] },
	icon: {
		width: 40,
		height: 40,
		borderRadius: radius.card,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.soft,
	},
	iconNew: { backgroundColor: colors.surface.tint },
	dot: { width: 9, height: 9, borderRadius: 5, marginTop: 6, backgroundColor: colors.brand[600] },
	readAll: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 },
});
