/**
 * Order chat (D-084): the buyer and the shop agree on payment, size or timing without sharing
 * phone numbers. Text and photos (e.g. an Easypaisa screenshot). Live via the socket, with a
 * 5-second refresh as a fallback; read-only 3 days after the order ended.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { CHAT_REPORT_REASONS, type ChatView } from '@qareebgo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	TextInput,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import { AppText, Avatar, BottomSheet, Button, IconButton, Notice } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { ORDER_KEYS, invalidateOrder } from '@/realtime';
import { colors, radius, space, typeStyle } from '@/theme';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';

export default function ChatScreen() {
	const { t, lang, rtl } = useLang();
	const queryClient = useQueryClient();
	const params = useLocalSearchParams<{ orderId: string; as?: string }>();
	const orderId = params.orderId;
	const as = params.as === 'shop' ? 'shop' : 'buyer';
	const scroll = useRef<ScrollViewInstance>(null);
	const [text, setText] = useState('');
	const [photoBusy, setPhotoBusy] = useState(false);
	const [photoError, setPhotoError] = useState<string | null>(null);
	const [reporting, setReporting] = useState<string | null>(null);

	const key = ORDER_KEYS.chat(orderId, as);
	const chat = useQuery({
		queryKey: key,
		queryFn: () => (as === 'shop' ? api.shopOrders.chat(orderId) : api.orders.chat(orderId)),
		refetchInterval: 5_000,
	});
	const send = useMutation({
		mutationFn: (body: { message: string; photoFileId?: string }) =>
			as === 'shop' ? api.shopOrders.sendChat(orderId, body) : api.orders.sendChat(orderId, body),
		onSuccess: (view: ChatView) => {
			queryClient.setQueryData(key, view);
			setText('');
		},
	});

	const report = useMutation({
		mutationFn: (v: { messageId: string; reason: (typeof CHAT_REPORT_REASONS)[number] }) =>
			as === 'shop'
				? api.shopOrders.reportChat(orderId, v.messageId, { reason: v.reason })
				: api.orders.reportChat(orderId, v.messageId, { reason: v.reason }),
		onSuccess: (view: ChatView) => {
			queryClient.setQueryData(key, view);
			setReporting(null);
		},
	});

	// Opening the chat reads it: the order's unread badge goes away.
	useEffect(() => {
		if (chat.dataUpdatedAt) invalidateOrder(orderId);
	}, [chat.dataUpdatedAt, orderId]);

	const sendPhoto = async () => {
		setPhotoError(null);
		setPhotoBusy(true);
		try {
			const taken = await takePhoto({ allowGallery: true });
			const file = await uploadPhoto(taken, 'CHAT');
			send.mutate({ message: text.trim(), photoFileId: file.id });
		} catch (e) {
			if (!(e instanceof PhotoError && e.code === 'CANCELLED'))
				setPhotoError(e instanceof PhotoError ? t(`errors.${e.code}`) : errorMessage(t, e));
		} finally {
			setPhotoBusy(false);
		}
	};

	const c = chat.data;
	const canSend = c?.canSend ?? false;

	return (
		<SafeAreaView
			style={[styles.flex, styles.bg, { direction: rtl ? 'rtl' : 'ltr' }]}
			edges={['top', 'left', 'right', 'bottom']}>
			<View style={styles.header}>
				<IconButton
					icon={rtl ? 'arrow-forward' : 'arrow-back'}
					label="back"
					onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
				/>
				<Avatar name={c?.withName} size={40} />
				<View style={styles.flex}>
					<AppText weight="bold" color={colors.ink.strong} numberOfLines={1}>
						{c?.withName ?? ''}
					</AppText>
					<AppText variant="small" color={colors.ink.muted}>
						{c ? t('chat.order', { orderNo: c.orderNo }) : ''}
					</AppText>
				</View>
			</View>

			<KeyboardAvoidingView style={styles.flex} behavior="padding">
				<ScrollView
					ref={scroll}
					contentContainerStyle={styles.list}
					onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
					keyboardShouldPersistTaps="handled">
					{chat.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
					{chat.isError ? <Notice tone="problem">{errorMessage(t, chat.error)}</Notice> : null}
					{c && c.items.length === 0 ? (
						<View style={styles.empty}>
							<View style={styles.emptyIcon}>
								<Ionicons name="chatbubbles-outline" size={32} color={colors.brand[600]} />
							</View>
							<AppText weight="bold" center color={colors.ink.strong}>
								{t('chat.emptyTitle')}
							</AppText>
							<AppText variant="small" center color={colors.ink.muted}>
								{as === 'shop' ? t('chat.emptyShop') : t('chat.emptyBuyer')}
							</AppText>
						</View>
					) : null}
					{c?.items.map((m) => (
						<View key={m.id} style={[styles.row, m.mine ? styles.rowMine : styles.rowTheirs]}>
							<Pressable
								accessibilityHint={m.mine ? undefined : t('chat.reportHint')}
								delayLongPress={350}
								onLongPress={
									m.mine || m.reportedByMe
										? undefined
										: () => {
												report.reset();
												setReporting(m.id);
											}
								}
								style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
								{m.photoUrl ? (
									<Image source={{ uri: m.photoUrl }} style={styles.photo} contentFit="cover" />
								) : m.message === '' ? (
									<AppText variant="small" color={m.mine ? colors.brand[100] : colors.ink.muted}>
										{t('chat.photoChecking')}
									</AppText>
								) : null}
								{m.message ? (
									<AppText color={m.mine ? colors.ink.inverse : colors.ink.strong}>
										{m.message}
									</AppText>
								) : null}
								<AppText
									variant="small"
									color={m.mine ? 'rgba(255,255,255,0.75)' : colors.ink.subtle}
									style={styles.time}>
									{m.reportedByMe ? `${t('chat.reported')} · ` : ''}
									{formatWhen(m.at, lang)}
								</AppText>
							</Pressable>
						</View>
					))}
				</ScrollView>

				{photoError ? (
					<View style={styles.notice}>
						<Notice tone="problem">{photoError}</Notice>
					</View>
				) : null}
				{send.isError ? (
					<View style={styles.notice}>
						<Notice tone="problem">{errorMessage(t, send.error)}</Notice>
					</View>
				) : null}

				{c && !canSend ? (
					<View style={styles.closed}>
						<Ionicons name="lock-closed-outline" size={16} color={colors.ink.muted} />
						<AppText variant="small" color={colors.ink.muted}>
							{c.locked ? t('chat.locked') : t('chat.closed')}
						</AppText>
					</View>
				) : (
					<View style={styles.composer}>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={t('chat.addPhoto')}
							disabled={!canSend || photoBusy || send.isPending}
							onPress={() => void sendPhoto()}
							style={styles.attach}>
							{photoBusy ? (
								<ActivityIndicator color={colors.brand[600]} />
							) : (
								<Ionicons name="image-outline" size={24} color={colors.brand[700]} />
							)}
						</Pressable>
						<TextInput
							testID="chat-input"
							value={text}
							onChangeText={setText}
							placeholder={t('chat.placeholder')}
							placeholderTextColor={colors.ink.subtle}
							multiline
							maxLength={1000}
							style={[styles.input, typeStyle('body', lang), { textAlign: rtl ? 'right' : 'left' }]}
						/>
						<Pressable
							testID="chat-send"
							accessibilityRole="button"
							accessibilityLabel={t('chat.send')}
							disabled={!canSend || !text.trim() || send.isPending}
							onPress={() => send.mutate({ message: text.trim() })}
							style={[styles.send, (!text.trim() || send.isPending) && styles.sendOff]}>
							{send.isPending ? (
								<ActivityIndicator color={colors.ink.inverse} />
							) : (
								<Ionicons
									name="send"
									size={20}
									color={colors.ink.inverse}
									style={rtl ? styles.flip : undefined}
								/>
							)}
						</Pressable>
					</View>
				)}
			</KeyboardAvoidingView>

			<BottomSheet
				visible={reporting !== null}
				onClose={() => setReporting(null)}
				title={t('chat.reportTitle')}>
				<AppText color={colors.ink.muted}>{t('chat.reportBody')}</AppText>
				{report.isError ? <Notice tone="problem">{errorMessage(t, report.error)}</Notice> : null}
				{CHAT_REPORT_REASONS.map((r) => (
					<Button
						key={r}
						kind="secondary"
						title={t(`chat.reasons.${r}`)}
						loading={report.isPending && report.variables?.reason === r}
						disabled={report.isPending}
						onPress={() => reporting && report.mutate({ messageId: reporting, reason: r })}
					/>
				))}
			</BottomSheet>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	bg: { backgroundColor: colors.surface.soft },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		paddingHorizontal: space[4],
		paddingVertical: space[3],
		backgroundColor: colors.surface.DEFAULT,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: colors.surface.lineStrong,
	},
	list: { padding: space[4], gap: space[2], flexGrow: 1 },
	empty: {
		alignItems: 'center',
		gap: space[2],
		paddingVertical: space[10],
		paddingHorizontal: space[6],
	},
	emptyIcon: {
		width: 64,
		height: 64,
		borderRadius: 32,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.surface.tint,
	},
	row: { flexDirection: 'row' },
	rowMine: { justifyContent: 'flex-end' },
	rowTheirs: { justifyContent: 'flex-start' },
	bubble: {
		maxWidth: '80%',
		gap: 4,
		paddingHorizontal: space[3],
		paddingVertical: space[2],
		borderRadius: radius.card,
	},
	mine: { backgroundColor: colors.brand[600], borderBottomRightRadius: 6 },
	theirs: {
		backgroundColor: colors.surface.DEFAULT,
		borderBottomLeftRadius: 6,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.surface.lineStrong,
	},
	photo: { width: 220, height: 220, borderRadius: 12 },
	time: { fontSize: 11, lineHeight: 14, alignSelf: 'flex-end' },
	notice: { paddingHorizontal: space[4], paddingBottom: space[2] },
	closed: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: space[2],
		padding: space[4],
		backgroundColor: colors.surface.DEFAULT,
	},
	composer: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: space[2],
		paddingHorizontal: space[3],
		paddingVertical: space[2],
		backgroundColor: colors.surface.DEFAULT,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.surface.lineStrong,
	},
	attach: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
	input: {
		flex: 1,
		maxHeight: 120,
		minHeight: 48,
		paddingHorizontal: space[4],
		paddingVertical: space[2],
		borderRadius: radius.card,
		backgroundColor: colors.surface.soft,
		color: colors.ink.strong,
	},
	send: {
		width: 48,
		height: 48,
		borderRadius: radius.card,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.brand[600],
	},
	sendOff: { opacity: 0.45 },
	flip: { transform: [{ scaleX: -1 }] },
});
