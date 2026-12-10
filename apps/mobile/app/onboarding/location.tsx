/**
 * Step 5: delivery location = GPS point + landmark text (docs/plan/10 §3.1).
 * The server decides the district from the GPS point; outside the service area the person
 * can still continue and look around.
 */
import type { GeoResolveResponse } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { useState } from 'react';
import { Button, Header, Notice, Screen, TextField } from '@/components/ui';
import { errorMessage, useLang } from '@/i18n';
import { api } from '@/api';
import { useSession } from '@/state/session';

type Point = { lat: number; lng: number };

export default function LocationScreen() {
	const { t, lang } = useLang();
	const queryClient = useQueryClient();
	const skipAddress = useSession((s) => s.skipAddress);
	const [point, setPoint] = useState<Point | null>(null);
	const [place, setPlace] = useState<GeoResolveResponse | null>(null);
	const [landmark, setLandmark] = useState('');
	const [error, setError] = useState<string | null>(null);
	/** Location refused with "don't ask again": only phone settings can turn it back on. */
	const [blocked, setBlocked] = useState(false);
	const [locating, setLocating] = useState(false);
	const [saving, setSaving] = useState(false);

	const locate = async () => {
		setError(null);
		setLocating(true);
		try {
			const permission = await Location.requestForegroundPermissionsAsync();
			if (!permission.granted) {
				setBlocked(!permission.canAskAgain);
				setError(t('location.permissionDenied'));
				return;
			}
			setBlocked(false);
			const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
			const next = { lat: position.coords.latitude, lng: position.coords.longitude };
			setPoint(next);
			setPlace(await api.geo.resolve(next.lat, next.lng));
		} catch (e) {
			setError((e as { code?: string }).code ? errorMessage(t, e) : t('location.gpsFailed'));
		} finally {
			setLocating(false);
		}
	};

	const save = async () => {
		if (!point) return;
		if (landmark.trim().length < 3) {
			setError(t('location.landmarkInvalid'));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			await api.addresses.create({
				landmarkText: landmark.trim(),
				lat: point.lat,
				lng: point.lng,
				isDefault: true,
			});
			await queryClient.invalidateQueries({ queryKey: ['me'] });
			router.replace('/');
		} catch (e) {
			setError(errorMessage(t, e));
		} finally {
			setSaving(false);
		}
	};

	const skip = async () => {
		await skipAddress();
		router.replace('/');
	};

	const areaName = place?.serviceArea
		? lang === 'ur' && place.serviceArea.nameUr
			? place.serviceArea.nameUr
			: place.serviceArea.name
		: '';

	return (
		<Screen>
			<Header title={t('location.title')} subtitle={t('location.subtitle')} />
			<Button
				testID="use-location"
				kind={point ? 'secondary' : 'primary'}
				title={locating ? t('location.locating') : t('location.useMyLocation')}
				icon="locate"
				loading={locating}
				onPress={() => void locate()}
			/>
			{place ? (
				<Notice tone={place.inServiceArea ? 'success' : 'info'}>
					{place.inServiceArea ? t('location.inside', { area: areaName }) : t('location.outside')}
				</Notice>
			) : null}
			{place?.inServiceArea ? (
				<>
					<TextField
						testID="landmark-input"
						label={t('location.landmarkLabel')}
						value={landmark}
						onChangeText={setLandmark}
						placeholder={t('location.landmarkPlaceholder')}
						maxLength={200}
					/>
					<Button
						testID="save-address"
						title={t('location.save')}
						icon="home"
						loading={saving}
						onPress={() => void save()}
					/>
				</>
			) : null}
			{error ? <Notice tone="problem">{error}</Notice> : null}
			{blocked ? (
				<Button
					kind="secondary"
					icon="settings-outline"
					title={t('permissions.openSettings')}
					onPress={() => void Linking.openSettings()}
				/>
			) : null}
			<Button
				testID="skip-location"
				kind="ghost"
				title={t('location.skip')}
				onPress={() => void skip()}
			/>
		</Screen>
	);
}
