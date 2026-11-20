/**
 * Search (docs/plan/10 §3.2): suggestions while typing (debounced), then full results.
 * Works for English, Urdu and Roman Urdu words ("cheeni", "آٹا").
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { api } from '@/api';
import { BasketBar } from '@/buyer/basket-bar';
import { useDeliveryAddress } from '@/buyer/point';
import { ProductList } from '@/buyer/product-list';
import { ShopRow } from '@/components/market';
import { AppText, Chip, Notice, Screen } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { colors, radius, space, touch, typeStyle } from '@/theme';

function useDebounced(value: string, ms: number) {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(timer);
	}, [value, ms]);
	return debounced;
}

export default function SearchScreen() {
	const { t, lang, rtl } = useLang();
	const { address } = useDeliveryAddress();
	const [text, setText] = useState('');
	const [submitted, setSubmitted] = useState<string | null>(null);
	const q = useDebounced(text.trim(), 300);
	const suggest = useQuery({
		queryKey: ['browse', 'suggest', q, address?.id],
		queryFn: () => api.browse.suggest(q, address!.lat, address!.lng),
		enabled: Boolean(address) && q.length >= 2 && submitted === null,
	});

	return (
		<View style={styles.flex}>
			<Screen>
				<View style={styles.bar}>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="back"
						onPress={() => router.back()}>
						<Ionicons
							name={rtl ? 'arrow-forward' : 'arrow-back'}
							size={24}
							color={colors.ink.strong}
						/>
					</Pressable>
					<TextInput
						testID="search-input"
						autoFocus
						value={text}
						onChangeText={(v) => {
							setText(v);
							setSubmitted(null);
						}}
						onSubmitEditing={() => text.trim().length >= 2 && setSubmitted(text.trim())}
						returnKeyType="search"
						placeholder={t('browse.searchPlaceholder')}
						placeholderTextColor={colors.ink.subtle}
						maxLength={80}
						style={[styles.input, typeStyle('body', lang), { textAlign: rtl ? 'right' : 'left' }]}
					/>
				</View>

				{submitted && address ? (
					<ProductList addressId={address.id} lat={address.lat} lng={address.lng} q={submitted} />
				) : (
					<>
						{q.length < 2 ? (
							<AppText color={colors.ink.muted}>{t('browse.searchHint')}</AppText>
						) : null}
						{suggest.isFetching ? <ActivityIndicator color={colors.brand[600]} /> : null}
						{suggest.isError ? (
							<Notice tone="problem">{errorMessage(t, suggest.error)}</Notice>
						) : null}
						{suggest.data ? (
							<>
								{suggest.data.categories.length > 0 ? (
									<View style={styles.chips}>
										{suggest.data.categories.map((c) => (
											<Chip
												key={c.id}
												icon="grid"
												label={lang === 'ur' ? c.nameUr : c.nameEn}
												onPress={() =>
													router.push({
														pathname: '/browse/category/[id]',
														params: { id: c.id, title: lang === 'ur' ? c.nameUr : c.nameEn },
													})
												}
											/>
										))}
									</View>
								) : null}
								{suggest.data.products.map((p) => (
									<Pressable
										key={p.id}
										accessibilityRole="button"
										onPress={() =>
											router.push({ pathname: '/browse/product/[id]', params: { id: p.id } })
										}
										style={styles.suggestion}>
										<Ionicons name="search" size={18} color={colors.ink.subtle} />
										<AppText style={styles.flex} numberOfLines={1}>
											{lang === 'ur' && p.nameUr ? p.nameUr : p.name}
										</AppText>
										<AppText variant="small" color={colors.ink.muted} numberOfLines={1}>
											{lang === 'ur' && p.shop.nameUr ? p.shop.nameUr : p.shop.name}
										</AppText>
									</Pressable>
								))}
								{suggest.data.shops.map((s) => (
									<ShopRow key={s.id} shop={s} />
								))}
								{suggest.data.products.length +
									suggest.data.shops.length +
									suggest.data.categories.length ===
								0 ? (
									<AppText color={colors.ink.muted}>{t('browse.noResults')}</AppText>
								) : null}
							</>
						) : null}
					</>
				)}
			</Screen>
			<BasketBar />
		</View>
	);
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	bar: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
	input: {
		flex: 1,
		minHeight: touch.primary,
		paddingHorizontal: space[4],
		borderRadius: radius.full,
		borderWidth: 1,
		borderColor: colors.surface.lineStrong,
		color: colors.ink.DEFAULT,
	},
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
	suggestion: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: space[3],
		minHeight: touch.min,
		borderBottomWidth: 1,
		borderBottomColor: colors.surface.line,
	},
});
