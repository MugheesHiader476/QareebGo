/**
 * Checks and cleans an uploaded photo (pure functions — no storage or database access).
 *
 *  1. The bytes must really be JPEG/PNG/WebP (magic bytes), whatever the phone claimed.
 *  2. Size limits on pixels protect the server from "decompression bomb" images.
 *  3. GPS is read FIRST (KYC / proof photos only — used to verify shop and delivery locations),
 *     then ALL metadata is removed: published photos must never reveal where someone lives.
 *  4. Product photos → WebP in several sizes; other photos → one cleaned JPEG.
 */
import { createHash } from 'node:crypto';
import exifReader from 'exif-reader';
import { fileTypeFromBuffer } from 'file-type';
import sharp, { type Metadata } from 'sharp';

export const MAX_PIXELS = 40_000_000; // ~ 8000 × 5000
export const MIN_SIDE_PX = 120;
export const PRODUCT_VARIANTS = { thumb: 200, medium: 400, large: 800, full: 1600 } as const;
const DOCUMENT_MAX_SIDE = 2000;

export class InvalidImageError extends Error {
	override name = 'InvalidImageError';
}

export type Gps = { lat: number; lng: number; takenAt: Date | null };

export type ProcessedImage = {
	sha256: string;
	width: number;
	height: number;
	gps: Gps | null;
	outputs: { name: string; body: Buffer; contentType: string }[];
};

export async function processImage(
	input: Buffer,
	kind: 'product' | 'document',
	readGps: boolean,
): Promise<ProcessedImage> {
	const type = await fileTypeFromBuffer(input);
	if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type.mime)) {
		throw new InvalidImageError('This is not a photo (JPEG, PNG or WebP).');
	}

	let meta: Metadata;
	try {
		meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
	} catch {
		throw new InvalidImageError('The photo could not be read.');
	}
	const width = meta.width ?? 0;
	const height = meta.height ?? 0;
	if (width * height > MAX_PIXELS) throw new InvalidImageError('The photo is too large.');
	if (Math.min(width, height) < MIN_SIDE_PX)
		throw new InvalidImageError('The photo is too small or blurry.');

	const gps = readGps && meta.exif ? readGpsFromExif(meta.exif) : null;
	// rotate() applies the camera orientation; sharp writes NO metadata unless asked → EXIF/GPS removed.
	const base = () => sharp(input, { limitInputPixels: MAX_PIXELS }).rotate();

	const outputs: ProcessedImage['outputs'] = [];
	if (kind === 'product') {
		for (const [name, size] of Object.entries(PRODUCT_VARIANTS)) {
			const body = await base()
				.resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
				.webp({ quality: name === 'thumb' ? 70 : 78 })
				.toBuffer();
			outputs.push({ name, body, contentType: 'image/webp' });
		}
	} else {
		const body = await base()
			.resize({
				width: DOCUMENT_MAX_SIDE,
				height: DOCUMENT_MAX_SIDE,
				fit: 'inside',
				withoutEnlargement: true,
			})
			.jpeg({ quality: 82, mozjpeg: true })
			.toBuffer();
		outputs.push({ name: 'document', body, contentType: 'image/jpeg' });
	}

	return {
		sha256: createHash('sha256').update(input).digest('hex'),
		width: meta.autoOrient?.width ?? width,
		height: meta.autoOrient?.height ?? height,
		gps,
		outputs,
	};
}

function readGpsFromExif(exif: Buffer): Gps | null {
	try {
		const data = exifReader(exif) as {
			GPSInfo?: {
				GPSLatitude?: number[];
				GPSLatitudeRef?: string;
				GPSLongitude?: number[];
				GPSLongitudeRef?: string;
			};
			Photo?: { DateTimeOriginal?: Date };
		};
		const g = data.GPSInfo;
		if (!g?.GPSLatitude || !g.GPSLongitude) return null;
		const toDecimal = (dms: number[], ref?: string) => {
			const [d = 0, m = 0, s = 0] = dms;
			const value = d + m / 60 + s / 3600;
			return ref === 'S' || ref === 'W' ? -value : value;
		};
		const lat = toDecimal(g.GPSLatitude, g.GPSLatitudeRef);
		const lng = toDecimal(g.GPSLongitude, g.GPSLongitudeRef);
		if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
			return null;
		return {
			lat: Math.round(lat * 1e6) / 1e6,
			lng: Math.round(lng * 1e6) / 1e6,
			takenAt: data.Photo?.DateTimeOriginal ?? null,
		};
	} catch {
		return null;
	}
}
