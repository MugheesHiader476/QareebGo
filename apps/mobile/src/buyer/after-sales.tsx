/**
 * After delivery (M5, owner D-074): rate the shop (and the rider, if a QareebGo rider delivered)
 * once the parcel arrived; not satisfied → complain within 24 h with a photo. The shop refunds
 * the buyer itself; QareebGo helps in the complaint.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { REVIEW_TAGS_RIDER, REVIEW_TAGS_SHOP, TicketCategory } from '@qareebgo/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { formatWhen } from '@/components/market';
import {
	AppText,
	Avatar,
	BottomSheet,
	Button,
	Card,
	Chip,
	Notice,
	Stars as StarsView,
	TextField,
} from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, space } from '@/theme';
import { PhotoError, takePhoto, uploadPhoto } from '@/upload';

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
	return (
		<View style={styles.stars}>
			{[1, 2, 3, 4, 5].map((n) => (
				<Pressable
					key={n}
					accessibilityRole="button"
					accessibilityLabel={`${n}`}
					onPress={() => onChange(n)}
					style={styles.star}>
					<Ionicons
						name={n <= value ? 'star' : 'star-outline'}
						size={34}
						color={colors.status.pending.fg}
					/>
				</Pressable>
			))}
		</View>
	);
}

export function AfterSales({ orderId }: { orderId: string }) {
	const { t, lang } = useLang();
	const state = useQuery({
		queryKey: ['after-sales', orderId],
		queryFn: () => api.afterSales.get(orderId),
	});
	const [sheet, setSheet] = useState<'rate' | 'complain' | null>(null);
	const [shopStars, setShopStars] = useState(0);
	const [riderStars, setRiderStars] = useState(0);
	const [shopTags, setShopTags] = useState<string[]>([]);
	const [riderTags, setRiderTags] = useState<string[]>([]);
	const [comment, setComment] = useState('');
	const [category, setCategory] = useState<(typeof TicketCategory.values)[number]>('MISSING_ITEM');
	const [message, setMessage] = useState('');
	const [photo, setPhoto] = useState<string | null>(null);
	const [photoBusy, setPhotoBusy] = useState(false);
	const s = state.data;

	const review = useMutation({
		mutationFn: () =>
			api.afterSales.review(orderId, {
				shop: {
					stars: shopStars,
					tags: shopTags as (typeof REVIEW_TAGS_SHOP)[number][],
					...(comment.trim() ? { comment: comment.trim() } : {}),
				},
				...(s?.canRateRider && riderStars
					? {
							rider: { stars: riderStars, tags: riderTags as (typeof REVIEW_TAGS_RIDER)[number][] },
						}
					: {}),
			}),
		onSuccess: () => {
			setSheet(null);
			void state.refetch();
		},
	});
	const complain = useMutation({
		mutationFn: () =>
			api.afterSales.complain(orderId, {
				category,
				message: message.trim(),
				...(photo ? { photoFileId: photo } : {}),
			}),
		onSuccess: (tk) => {
			setSheet(null);
			void state.refetch();
			router.push({ pathname: '/ticket/[id]', params: { id: tk.id } });
		},
	});
	const toggle = (list: string[], set: (v: string[]) => void, tag: string) =>
		set(list.includes(tag) ? list.filter((x) => x !== tag) : [...list, tag]);

	const addPhoto = async () => {
		setPhotoBusy(true);
		try {
			setPhoto((await uploadPhoto(await takePhoto({ allowGallery: true }), 'TICKET')).id);
		} catch (e) {
			if (!(e instanceof PhotoError && e.code === 'CANCELLED')) complain.reset();
		} finally {
			setPhotoBusy(false);
		}
	};

	if (!s || (!s.canReview && !s.myReview && !s.canComplain && !s.ticketId)) return null;

	return (
		<Card style={styles.gap}>
			{s.myReview ? (
				<AppText color={colors.status.done.fg}>
					{t('afterSales.yourRating', {
						shop: s.myReview.shopStars,
						rider: s.myReview.riderStars
							? t('afterSales.riderStars', { stars: s.myReview.riderStars })
							: '',
					})}
				</AppText>
			) : null}
			{s.canReview ? (
				<Button
					testID="rate-order"
					icon="star"
					title={t('afterSales.rate')}
					onPress={() => setSheet('rate')}
				/>
			) : null}
			{s.canComplain ? (
				<>
					<Button
						kind="secondary"
						icon="alert-circle"
						title={t('afterSales.complain')}
						onPress={() => setSheet('complain')}
					/>
					{s.complaintUntil ? (
						<AppText variant="small" color={colors.ink.muted}>
							{t('afterSales.complainHelp', { time: formatWhen(s.complaintUntil, lang) })}
						</AppText>
					) : null}
				</>
			) : null}
			{s.ticketId ? (
				<Button
					kind="secondary"
					icon="chatbubbles"
					title={t('afterSales.viewComplaint')}
					onPress={() =>
						router.push({ pathname: '/ticket/[id]', params: { id: s.ticketId as string } })
					}
				/>
			) : null}

			<BottomSheet
				visible={sheet === 'rate'}
				onClose={() => setSheet(null)}
				title={t('afterSales.rateTitle')}>
				<AppText variant="label">{t('afterSales.shop')}</AppText>
				<Stars value={shopStars} onChange={setShopStars} />
				<View style={styles.chips}>
					{REVIEW_TAGS_SHOP.map((tag) => (
						<Chip
							key={tag}
							label={t(`afterSales.shopTags.${tag}`)}
							selected={shopTags.includes(tag)}
							onPress={() => toggle(shopTags, setShopTags, tag)}
						/>
					))}
				</View>
				<TextField
					label={t('afterSales.comment')}
					value={comment}
					onChangeText={setComment}
					maxLength={500}
					multiline
				/>
				{s.canRateRider ? (
					<>
						<AppText variant="label">{t('afterSales.rider')}</AppText>
						<Stars value={riderStars} onChange={setRiderStars} />
						<View style={styles.chips}>
							{REVIEW_TAGS_RIDER.map((tag) => (
								<Chip
									key={tag}
									label={t(`afterSales.riderTags.${tag}`)}
									selected={riderTags.includes(tag)}
									onPress={() => toggle(riderTags, setRiderTags, tag)}
								/>
							))}
						</View>
					</>
				) : null}
				{review.isError ? <Notice tone="problem">{errorMessage(t, review.error)}</Notice> : null}
				<Button
					icon="send"
					title={t('afterSales.send')}
					disabled={!shopStars}
					loading={review.isPending}
					onPress={() => review.mutate()}
				/>
			</BottomSheet>

			<BottomSheet
				visible={sheet === 'complain'}
				onClose={() => setSheet(null)}
				title={t('afterSales.complainTitle')}>
				<View style={styles.chips}>
					{TicketCategory.values.map((c) => (
						<Chip
							key={c}
							label={t(`afterSales.categories.${c}`)}
							selected={category === c}
							onPress={() => setCategory(c)}
						/>
					))}
				</View>
				<TextField
					label={t('afterSales.describe')}
					value={message}
					onChangeText={setMessage}
					maxLength={1000}
					multiline
				/>
				<Button
					kind="secondary"
					icon={photo ? 'checkmark-circle' : 'camera'}
					title={photo ? t('afterSales.photoAdded') : t('afterSales.addPhoto')}
					loading={photoBusy}
					onPress={() => void addPhoto()}
				/>
				{complain.isError ? (
					<Notice tone="problem">{errorMessage(t, complain.error)}</Notice>
				) : null}
				<Button
					icon="send"
					title={t('afterSales.sendComplaint')}
					disabled={message.trim().length < 5 || photoBusy}
					loading={complain.isPending}
					onPress={() => complain.mutate()}
				/>
			</BottomSheet>
		</Card>
	);
}

/** Shop page: average, count and the latest reviews (first names only). */
export function ShopReviews({ shopId }: { shopId: string }) {
	const { t, lang } = useLang();
	const reviews = useQuery({
		queryKey: ['browse', 'reviews', shopId],
		queryFn: () => api.afterSales.shopReviews(shopId),
	});
	const r = reviews.data;
	if (!r) return null;
	return (
		<Card style={styles.gap}>
			<AppText variant="heading" color={colors.ink.strong}>
				{t('reviews.title')}
			</AppText>
			{r.ratingCount ? (
				<View style={styles.summary}>
					<AppText variant="title" color={colors.ink.strong}>
						{r.ratingAvg.toFixed(1)}
					</AppText>
					<View style={styles.gapSmall}>
						<StarsView value={r.ratingAvg} size={16} />
						<AppText variant="small" color={colors.ink.muted}>
							{t('reviews.count', { rating: r.ratingAvg.toFixed(1), count: r.ratingCount })}
						</AppText>
					</View>
				</View>
			) : (
				<AppText color={colors.ink.muted}>{t('reviews.none')}</AppText>
			)}
			{r.items.slice(0, 3).map((x) => (
				<View key={x.id} style={styles.review}>
					<View style={styles.reviewHead}>
						<Avatar name={x.author} size={32} color={colors.ink.subtle} />
						<View style={styles.flex1}>
							<AppText weight="semibold" color={colors.ink.strong}>
								{x.author}
							</AppText>
							<AppText variant="small" color={colors.ink.subtle}>
								{formatWhen(x.at, lang)}
							</AppText>
						</View>
						<StarsView value={x.stars} />
					</View>
					{x.tags.length ? (
						<AppText variant="small" color={colors.ink.muted}>
							{x.tags.map((tag) => t(`afterSales.shopTags.${tag}`)).join(' · ')}
						</AppText>
					) : null}
					{x.comment ? <AppText>{x.comment}</AppText> : null}
				</View>
			))}
		</Card>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space[2] },
	gapSmall: { gap: 2 },
	flex1: { flex: 1 },
	summary: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	reviewHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	stars: { flexDirection: 'row', gap: space[1] },
	star: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
	review: {
		gap: space[1],
		paddingTop: space[2],
		borderTopWidth: 1,
		borderTopColor: colors.surface.line,
	},
});
