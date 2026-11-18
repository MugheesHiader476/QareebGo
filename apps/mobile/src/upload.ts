/**
 * Photo upload from the phone (docs/plan/05 §4.3, 10 §1 "compress before upload"):
 * camera → shrink (max 1600 px, JPEG) → upload link → PUT straight to storage → complete →
 * wait until the server has checked and cleaned it.
 */
import type { FilePurpose, FileView } from '@qareebgo/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { api } from '@/api';

const MAX_SIDE = 1600;

export type TakenPhoto = {
	uri: string;
	/** Phone GPS at the moment the photo was taken (KYC shop photo needs it). */
	location: { lat: number; lng: number; at: string } | null;
};

export class PhotoError extends Error {
	constructor(
		readonly code:
			'CAMERA_PERMISSION' | 'CANCELLED' | 'UPLOAD_FAILED' | 'PHOTO_REJECTED' | 'PROCESSING_SLOW',
		message?: string,
	) {
		super(message ?? code);
	}
}

/** Opens the camera (never the gallery for KYC — docs/plan/05 §4.1). */
export async function takePhoto(options: {
	front?: boolean;
	withLocation?: boolean;
	allowGallery?: boolean;
}): Promise<TakenPhoto> {
	let result: ImagePicker.ImagePickerResult;
	if (options.allowGallery) {
		result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
	} else {
		const permission = await ImagePicker.requestCameraPermissionsAsync();
		if (!permission.granted) throw new PhotoError('CAMERA_PERMISSION');
		result = await ImagePicker.launchCameraAsync({
			mediaTypes: ['images'],
			quality: 1,
			cameraType: options.front ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
		});
	}
	const asset = result.canceled ? null : result.assets[0];
	if (!asset) throw new PhotoError('CANCELLED');

	let location: TakenPhoto['location'] = null;
	if (options.withLocation) {
		const permission = await Location.requestForegroundPermissionsAsync();
		if (permission.granted) {
			const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
			location = {
				lat: position.coords.latitude,
				lng: position.coords.longitude,
				at: new Date(position.timestamp).toISOString(),
			};
		}
	}

	// Shrink before upload: a cheap phone's 12 MP photo becomes a few hundred KB.
	const wide = (asset.width ?? MAX_SIDE) >= (asset.height ?? 0);
	const context = ImageManipulator.manipulate(asset.uri);
	if (Math.max(asset.width ?? 0, asset.height ?? 0) > MAX_SIDE) {
		context.resize(wide ? { width: MAX_SIDE } : { height: MAX_SIDE });
	}
	const image = await context.renderAsync();
	const saved = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG });
	return { uri: saved.uri, location };
}

/** Uploads a taken photo and waits (up to ~30 s) until the server marks it READY. */
export async function uploadPhoto(photo: TakenPhoto, purpose: FilePurpose): Promise<FileView> {
	const blob = await (await fetch(photo.uri)).blob();
	const link = await api.files.uploadUrl({ purpose, mime: 'image/jpeg', sizeBytes: blob.size });
	const put = await fetch(link.url, { method: 'PUT', headers: link.headers, body: blob });
	if (!put.ok) throw new PhotoError('UPLOAD_FAILED');
	let file = await api.files.complete(link.fileId);
	for (let i = 0; i < 15 && file.status === 'PENDING_UPLOAD'; i += 1) {
		await new Promise((resolve) => setTimeout(resolve, 2000));
		file = await api.files.get(link.fileId);
	}
	if (file.status === 'REJECTED')
		throw new PhotoError('PHOTO_REJECTED', file.rejectReason ?? undefined);
	return file;
}
