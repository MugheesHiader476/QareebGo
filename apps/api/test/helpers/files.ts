/** Real phone-like photos and the full upload flow (link → PUT → complete → processed). */
import sharp from 'sharp';
import request from 'supertest';
import { expect } from 'vitest';
import { FilesService } from '../../src/files/files.service.js';
import type { TestApp } from './app.js';

const dms = (value: number) => {
	const deg = Math.floor(value);
	const minutes = (value - deg) * 60;
	const min = Math.floor(minutes);
	const sec = Math.round((minutes - min) * 60 * 100);
	return `${deg}/1 ${min}/1 ${sec}/100`;
};

/** A JPEG with GPS in its EXIF (default: inside the test district's service area). */
export async function photo(
	gps: { lat: number; lng: number } | null = { lat: 31.52, lng: 74.35 },
	colour = '#2a9a2a',
) {
	const image = sharp({
		create: { width: 640, height: 480, channels: 3, background: colour },
	}).jpeg();
	if (!gps) return image.toBuffer();
	return image
		.withExif({
			IFD0: { Make: 'TestPhone' },
			IFD3: {
				GPSLatitudeRef: 'N',
				GPSLatitude: dms(gps.lat),
				GPSLongitudeRef: 'E',
				GPSLongitude: dms(gps.lng),
			},
		})
		.toBuffer();
}

/** Uploads and processes a photo as the given user; returns the READY file id. */
export async function uploadPhoto(
	t: TestApp,
	auth: Record<string, string>,
	purpose: 'KYC' | 'PRODUCT_IMAGE' | 'PROOF' | 'DEPOSIT_PROOF' | 'TICKET' | 'CHAT',
	body?: Buffer,
): Promise<string> {
	const bytes = body ?? (await photo());
	const link = await request(t.http)
		.post('/v1/files/upload-url')
		.set(auth)
		.send({ purpose, mime: 'image/jpeg', sizeBytes: bytes.length })
		.expect(200);
	const put = await fetch(link.body.url, {
		method: 'PUT',
		headers: link.body.headers,
		body: new Uint8Array(bytes),
	});
	expect(put.ok).toBe(true);
	await request(t.http).post(`/v1/files/${link.body.fileId}/complete`).set(auth).expect(202);
	// The worker would do this; tests run it directly.
	await t.app.get(FilesService).processUpload(link.body.fileId);
	return link.body.fileId as string;
}
