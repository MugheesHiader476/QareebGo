/**
 * "Open your shop" status screen (docs/plan/10 §3.3): what happens next, in plain words.
 * Draft / needs-info → continue the wizard; submitted → waiting; rejected → reason + re-apply
 * date; approved → celebrate and add the first product.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api } from '@/api';
import { AppText, Button, Card, Header, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { SHOP_QUERY } from '@/shop/queries';
import { useSession } from '@/state/session';
import { colors, space } from '@/theme';

export default function ShopOnboardingStatus() {
	const { t, lang } = useLang();
	const queryClient = useQueryClient();
	const setMode = useSession((s) => s.setMode);
	const shop = useQuery({ queryKey: SHOP_QUERY, queryFn: () => api.shop.get() });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

	if (shop.isPending) {
		return (
			<Screen scroll={false} style={styles.center}>
				<ActivityIndicator color={colors.brand[600]} />
			</Screen>
		);
	}
	if (shop.isError) {
		return (
			<Screen>
				<Header title={t('shopOnboarding.title')} onBack={back} />
				<Notice tone="problem">{errorMessage(t, shop.error)}</Notice>
				<Button title={t('common.retry')} icon="refresh" onPress={() => void shop.refetch()} />
			</Screen>
		);
	}

	const v = shop.data.verification;
	const status = v?.status;

	const reapply = async () => {
		setBusy(true);
		setError(null);
		try {
			queryClient.setQueryData(SHOP_QUERY, await api.shop.reapply());
			router.push('/shop-onboarding/wizard');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setBusy(false);
		}
	};

	const openShop = async () => {
		await queryClient.invalidateQueries({ queryKey: ['me'] });
		await setMode('shop');
		router.replace('/shop/products');
	};

	const reapplyDate = v?.reapplyAfter
		? new Date(v.reapplyAfter).toLocaleDateString(lang === 'ur' ? 'ur-PK' : 'en-PK', {
				dateStyle: 'medium',
			})
		: null;
	const canReapply = v?.reapplyAfter ? new Date(v.reapplyAfter).getTime() <= Date.now() : false;

	return (
		<Screen>
			<Header title={shop.data.shop?.name ?? t('shopOnboarding.title')} onBack={back} />

			{!status ? (
				<Card style={styles.card}>
					<Bubble icon="storefront" color={colors.brand[600]} />
					<AppText center>{t('shopOnboarding.intro')}</AppText>
					<Button
						testID="start-shop"
						title={t('shopOnboarding.start')}
						icon="arrow-forward"
						onPress={() => router.push('/shop-onboarding/wizard')}
					/>
				</Card>
			) : null}

			{status === 'DRAFT' ? (
				<Card style={styles.card}>
					<Bubble icon="create" color={colors.status.pending.fg} />
					<AppText variant="heading" center>
						{t('shopOnboarding.draftTitle')}
					</AppText>
					<Button
						title={t('shopOnboarding.continueApplication')}
						icon="arrow-forward"
						onPress={() => router.push('/shop-onboarding/wizard')}
					/>
				</Card>
			) : null}

			{status === 'NEEDS_INFO' ? (
				<Card style={styles.card}>
					<Bubble icon="alert-circle" color={colors.status.pending.fg} />
					<AppText variant="heading" center>
						{t('shopOnboarding.needsInfoTitle')}
					</AppText>
					{v?.needsInfoItems.map((item) => (
						<AppText key={item}>• {item}</AppText>
					))}
					{v?.decisionReason ? (
						<AppText color={colors.ink.muted}>{v.decisionReason}</AppText>
					) : null}
					<Button
						title={t('shopOnboarding.continueApplication')}
						icon="arrow-forward"
						onPress={() => router.push('/shop-onboarding/wizard')}
					/>
				</Card>
			) : null}

			{status === 'SUBMITTED' || status === 'UNDER_REVIEW' ? (
				<Card style={styles.card}>
					<Bubble icon="time" color={colors.status.progress.fg} />
					<AppText variant="heading" center>
						{t('shopOnboarding.submittedTitle')}
					</AppText>
					<AppText center color={colors.ink.muted}>
						{t('shopOnboarding.submittedBody')}
					</AppText>
					<Button
						kind="secondary"
						title={t('common.retry')}
						icon="refresh"
						onPress={() => void shop.refetch()}
					/>
				</Card>
			) : null}

			{status === 'REJECTED' ? (
				<Card style={styles.card}>
					<Bubble icon="close-circle" color={colors.status.problem.fg} />
					<AppText variant="heading" center>
						{t('shopOnboarding.rejectedTitle')}
					</AppText>
					{v?.decisionReason ? <AppText center>{v.decisionReason}</AppText> : null}
					{reapplyDate && !canReapply ? (
						<AppText center color={colors.ink.muted}>
							{t('shopOnboarding.reapplyOn', { date: reapplyDate })}
						</AppText>
					) : null}
					<Button
						title={t('shopOnboarding.reapply')}
						icon="refresh"
						disabled={!canReapply}
						loading={busy}
						onPress={() => void reapply()}
					/>
				</Card>
			) : null}

			{status === 'APPROVED' ? (
				<Card style={styles.card}>
					<Bubble icon="checkmark-circle" color={colors.status.done.fg} />
					<AppText variant="heading" center>
						{t('shopOnboarding.approvedTitle')}
					</AppText>
					<AppText center color={colors.ink.muted}>
						{t('shopOnboarding.approvedBody')}
					</AppText>
					<Button
						testID="add-first-product"
						title={t('shopOnboarding.addFirstProduct')}
						icon="add-circle"
						onPress={() => void openShop()}
					/>
				</Card>
			) : null}

			{error ? <Notice tone="problem">{error}</Notice> : null}
			{status !== 'APPROVED' ? (
				<Button
					kind="ghost"
					icon="basket"
					title={t('shopOnboarding.backToBuying')}
					onPress={() => void setMode('buyer').then(() => router.replace('/buyer/home'))}
				/>
			) : null}
		</Screen>
	);
}

function Bubble({
	icon,
	color,
}: {
	icon: React.ComponentProps<typeof Ionicons>['name'];
	color: string;
}) {
	return (
		<View style={[styles.bubble, { backgroundColor: colors.surface.tint }]}>
			<Ionicons name={icon} size={40} color={color} />
		</View>
	);
}

const styles = StyleSheet.create({
	center: { justifyContent: 'center', alignItems: 'center' },
	card: { alignItems: 'stretch', gap: space[4], paddingVertical: space[6] },
	bubble: {
		width: 80,
		height: 80,
		borderRadius: 40,
		alignItems: 'center',
		justifyContent: 'center',
		alignSelf: 'center',
	},
});
