/**
 * A complaint (M5): messages between buyer, shop and QareebGo, and the decision. The same screen
 * serves the buyer (`as=buyer`, default) and the shop (`as=shop`).
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import { AppText, Button, Card, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space } from '@/theme';

export default function TicketScreen() {
	const { t, lang } = useLang();
	const { id, as } = useLocalSearchParams<{ id: string; as?: string }>();
	const shop = as === 'shop';
	const [text, setText] = useState('');
	const ticket = useQuery({
		queryKey: ['ticket', id, shop],
		queryFn: () => (shop ? api.afterSales.shopTicket(id) : api.afterSales.ticket(id)),
		refetchInterval: 30_000,
	});
	const send = useMutation({
		mutationFn: () =>
			shop ? api.afterSales.shopReply(id, text.trim()) : api.afterSales.reply(id, text.trim()),
		onSuccess: () => {
			setText('');
			void ticket.refetch();
		},
	});
	const tk = ticket.data;
	const me = shop ? 'SHOP' : 'BUYER';

	return (
		<Screen>
			<Header
				title={t('ticket.title')}
				onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
			/>
			{ticket.isPending ? <ActivityIndicator color={colors.brand[600]} /> : null}
			{ticket.isError ? <Notice tone="problem">{errorMessage(t, ticket.error)}</Notice> : null}
			{tk ? (
				<>
					<Card style={styles.gap}>
						{tk.orderNo ? (
							<AppText weight="semibold">{t('ticket.order', { orderNo: tk.orderNo })}</AppText>
						) : null}
						<AppText color={colors.ink.muted}>
							{`${t(`afterSales.categories.${tk.category}`)} · ${t(`ticket.statuses.${tk.status}`)}`}
						</AppText>
						{tk.resolution ? (
							<Notice tone="success">{t('ticket.decision', { text: tk.resolution })}</Notice>
						) : null}
					</Card>
					{tk.messages.map((msg, i) => (
						<View
							key={`${msg.at}-${i}`}
							style={[
								styles.bubble,
								msg.from === me ? styles.mine : msg.from === 'QAREEBGO' ? styles.team : null,
							]}>
							<AppText variant="small" weight="semibold" color={colors.ink.muted}>
								{`${t(`ticket.from.${msg.from}`)} · ${formatWhen(msg.at, lang)}`}
							</AppText>
							<AppText>{msg.body}</AppText>
							{msg.hasPhoto ? (
								<AppText variant="small" color={colors.ink.muted}>
									{t('ticket.photo')}
								</AppText>
							) : null}
						</View>
					))}
					{tk.canReply ? (
						<>
							<TextField
								label={t('ticket.reply')}
								value={text}
								onChangeText={setText}
								multiline
								maxLength={1000}
							/>
							{send.isError ? <Notice tone="problem">{errorMessage(t, send.error)}</Notice> : null}
							<Button
								icon="send"
								title={t('ticket.send')}
								disabled={!text.trim()}
								loading={send.isPending}
								onPress={() => send.mutate()}
							/>
						</>
					) : (
						<AppText color={colors.ink.muted}>{t('ticket.closed')}</AppText>
					)}
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space[2] },
	bubble: {
		gap: space[1],
		padding: space[3],
		borderRadius: radius.lg,
		backgroundColor: colors.surface.soft,
		marginEnd: space[8],
	},
	mine: { backgroundColor: colors.surface.tint, marginEnd: 0, marginStart: space[8] },
	team: { borderWidth: 1, borderColor: colors.brand[500] },
});
