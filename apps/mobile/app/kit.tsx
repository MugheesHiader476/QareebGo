/** Design kit: the template's building blocks converted to native components (docs/plan/10 §0). */
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
	AppText,
	BottomSheet,
	Button,
	Card,
	Chip,
	Header,
	ProductCard,
	Screen,
	Stepper,
} from '@/components/ui';
import { useLang } from '@/i18n';
import { colors, space } from '@/theme';

/** Development only (F2): release builds send a deep link to /kit back to the start. */
export default function DesignKitRoute() {
	if (!__DEV__) return <Redirect href="/" />;
	return <DesignKit />;
}

function DesignKit() {
	const { t } = useLang();
	const [qty, setQty] = useState(1);
	const [cardQty, setCardQty] = useState(0);
	const [chip, setChip] = useState(0);
	const [sheet, setSheet] = useState(false);

	return (
		<Screen>
			<Header title={t('kit.title')} subtitle={t('kit.subtitle')} onBack={() => router.back()} />

			<Section title={t('kit.buttons')}>
				<Button title={t('common.continue')} icon="arrow-forward" onPress={() => undefined} />
				<Button kind="secondary" title={t('common.save')} icon="save" onPress={() => undefined} />
				<Button kind="ghost" title={t('common.back')} onPress={() => undefined} />
				<Button title={t('common.loading')} loading onPress={() => undefined} />
			</Section>

			<Section title={t('kit.chips')}>
				<View style={styles.row}>
					{['All', 'Fruit & veg', 'Bakery'].map((label, i) => (
						<Chip key={label} label={label} selected={chip === i} onPress={() => setChip(i)} />
					))}
				</View>
			</Section>

			<Section title={t('kit.stepper')}>
				<Stepper value={qty} onChange={setQty} />
			</Section>

			<Section title={t('kit.productCard')}>
				<View style={styles.row}>
					<ProductCard
						name={t('kit.sampleProduct')}
						unit="500 g"
						pricePaisa={12_000}
						compareAtPaisa={15_000}
						shopName={t('kit.sampleShop')}
						quantity={cardQty}
						onChangeQuantity={setCardQty}
						addLabel={t('kit.addToBasket')}
					/>
					<ProductCard
						name="Dalda 1 kg"
						unit="1 kg"
						pricePaisa={56_000}
						shopName="Al-Madina Store"
						quantity={2}
						onChangeQuantity={() => undefined}
						addLabel={t('kit.addToBasket')}
					/>
				</View>
			</Section>

			<Section title={t('kit.sheet')}>
				<Button
					kind="secondary"
					icon="chevron-up"
					title={t('kit.openSheet')}
					onPress={() => setSheet(true)}
				/>
			</Section>

			<BottomSheet visible={sheet} onClose={() => setSheet(false)} title={t('kit.sheet')}>
				<AppText color={colors.ink.muted}>{t('kit.sheetBody')}</AppText>
				<Button title={t('common.done')} onPress={() => setSheet(false)} />
			</BottomSheet>
		</Screen>
	);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<Card style={styles.section}>
			<AppText variant="label" color={colors.ink.muted}>
				{title}
			</AppText>
			{children}
		</Card>
	);
}

const styles = StyleSheet.create({
	section: { gap: space[3] },
	row: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
});
