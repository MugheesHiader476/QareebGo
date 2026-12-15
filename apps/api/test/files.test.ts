import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FilesService } from '../src/files/files.service.js';
import { StorageService } from '../src/files/storage.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';

/** A real JPEG with GPS (31.52°N, 74.35°E) in its EXIF, like a phone camera photo. */
async function photoWithGps(): Promise<Buffer> {
	return sharp({ create: { width: 640, height: 480, channels: 3, background: '#2a9a2a' } })
		.jpeg()
		.withExif({
			IFD0: { Make: 'TestPhone' },
			IFD3: {
				GPSLatitudeRef: 'N',
				GPSLatitude: '31/1 31/1 1200/100',
				GPSLongitudeRef: 'E',
				GPSLongitude: '74/1 21/1 0/1',
			},
		})
		.toBuffer();
}

describe('photo uploads', () => {
	let t: TestApp;
	let files: FilesService;
	let storage: StorageService;
	let owner: Awaited<ReturnType<typeof loginAs>>;
	let intruder: Awaited<ReturnType<typeof loginAs>>;

	beforeAll(async () => {
		t = await createTestApp();
		files = t.app.get(FilesService);
		storage = t.app.get(StorageService);
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		owner = await loginAs(t, '03000000001');
		intruder = await loginAs(t, '03000000002');
	});

	/** Request link → PUT bytes to storage → complete. Returns the file id. */
	async function upload(purpose: string, body: Buffer, mime = 'image/jpeg') {
		const link = await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose, mime, sizeBytes: body.length })
			.expect(200);
		const put = await fetch(link.body.url, {
			method: 'PUT',
			headers: link.body.headers,
			body: new Uint8Array(body),
		});
		expect(put.ok).toBe(true);
		await request(t.http)
			.post(`/v1/files/${link.body.fileId}/complete`)
			.set(owner.auth)
			.expect(202);
		return link.body.fileId as string;
	}

	it('KYC photo: GPS is kept privately for checking, but the stored photo has no metadata', async () => {
		const id = await upload('KYC', await photoWithGps());
		expect(await files.processUpload(id)).toBe('READY');

		const row = await t.prisma.file.findUniqueOrThrow({ where: { id } });
		expect(row).toMatchObject({
			status: 'READY',
			bucket: 'private',
			mime: 'image/jpeg',
			width: 640,
			height: 480,
		});
		expect(row.capturedLat).toBeCloseTo(31.52, 2);
		expect(row.capturedLng).toBeCloseTo(74.35, 2);

		const stored = await storage.get('private', row.key);
		expect((await sharp(stored).metadata()).exif).toBeUndefined();
		// The raw upload was removed from the holding area.
		expect(await storage.head('private', `incoming/${id}`)).toBeNull();

		const view = await request(t.http).get(`/v1/files/${id}`).set(owner.auth).expect(200);
		expect(view.body.status).toBe('READY');
		expect((await fetch(view.body.url)).status).toBe(200); // short-lived signed link works
		const direct = await fetch(`http://127.0.0.1:9000/qareebgo-private/${row.key}`);
		expect(direct.status).toBe(403); // but the private photo is not publicly readable
		// A signed link stops working when it expires, and an edited signature never works (P5.5).
		const short = await storage.presignGet(row.key, 1);
		expect((await fetch(short)).status).toBe(200);
		const tampered = short.replace(
			/X-Amz-Signature=([0-9a-f])/,
			(_m, c: string) => `X-Amz-Signature=${c === '0' ? '1' : '0'}`,
		);
		expect((await fetch(tampered)).status).toBe(403);
		await new Promise((r) => setTimeout(r, 2_100));
		expect((await fetch(short)).status).toBe(403);
	});

	it('product photo: published as WebP in 4 sizes, public, without GPS', async () => {
		const id = await upload('PRODUCT_IMAGE', await photoWithGps());
		expect(await files.processUpload(id)).toBe('READY');
		const row = await t.prisma.file.findUniqueOrThrow({ where: { id } });
		expect(row.capturedLat).toBeNull(); // product photos never keep location
		const view = await request(t.http).get(`/v1/files/${id}`).set(owner.auth).expect(200);
		expect(Object.keys(view.body.variants).sort()).toEqual(['full', 'large', 'medium', 'thumb']);
		const thumb = await fetch(view.body.variants.thumb);
		expect(thumb.status).toBe(200);
		const thumbMeta = await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();
		expect(thumbMeta.format).toBe('webp');
		expect(thumbMeta.width).toBe(200);
		expect(thumbMeta.exif).toBeUndefined();
	});

	it('a fake "photo" (text file) is rejected and never published', async () => {
		const id = await upload(
			'PRODUCT_IMAGE',
			Buffer.from('#!/bin/sh\necho not an image\n'.repeat(20)),
		);
		expect(await files.processUpload(id)).toBe('REJECTED');
		const view = await request(t.http).get(`/v1/files/${id}`).set(owner.auth).expect(200);
		expect(view.body).toMatchObject({
			status: 'REJECTED',
			url: null,
			rejectReason: expect.stringMatching(/not a photo/),
		});
	});

	it('tiny images are rejected', async () => {
		const tiny = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#000' } })
			.jpeg()
			.toBuffer();
		const id = await upload('KYC', tiny);
		expect(await files.processUpload(id)).toBe('REJECTED');
	});

	it('size limits: too big is refused up front, and storage refuses a body bigger than declared', async () => {
		await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose: 'PRODUCT_IMAGE', mime: 'image/jpeg', sizeBytes: 50 * 1024 * 1024 })
			.expect(400);

		const link = await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose: 'PRODUCT_IMAGE', mime: 'image/jpeg', sizeBytes: 1000 })
			.expect(200);
		const big = Buffer.alloc(4 * 1024 * 1024, 1);
		// SEC-F02: the signed Content-Length makes storage refuse the oversize body outright.
		const put = await fetch(link.body.url, {
			method: 'PUT',
			headers: link.body.headers,
			body: new Uint8Array(big),
		});
		expect(put.ok).toBe(false);
		const res = await request(t.http)
			.post(`/v1/files/${link.body.fileId}/complete`)
			.set(owner.auth)
			.expect(422);
		expect(res.body.error.code).toBe('UPLOAD_MISSING');
	});

	it('uploads never completed are swept after an hour (bytes deleted, row rejected)', async () => {
		const link = await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose: 'PRODUCT_IMAGE', mime: 'image/jpeg', sizeBytes: 3 })
			.expect(200);
		const put = await fetch(link.body.url, {
			method: 'PUT',
			headers: link.body.headers,
			body: new Uint8Array([1, 2, 3]),
		});
		expect(put.ok).toBe(true);
		const files = t.app.get(FilesService);
		expect(await files.sweepAbandoned(new Date())).toBe(0); // still fresh
		expect(await files.sweepAbandoned(new Date(Date.now() + 2 * 3_600_000))).toBe(1);
		const row = await t.prisma.file.findUniqueOrThrow({ where: { id: link.body.fileId } });
		expect(row.status).toBe('REJECTED');
		expect(await t.app.get(StorageService).head('private', `incoming/${row.id}`)).toBeNull();
	});

	it('the sweep never touches a completed upload still waiting for the worker', async () => {
		const id = await upload('KYC', await photoWithGps());
		// Worker down or busy for hours: the queued photo must survive and be processed later.
		expect(await files.sweepAbandoned(new Date(Date.now() + 2 * 3_600_000))).toBe(0);
		expect(await files.processUpload(id)).toBe('READY');
	});

	it('only photo types are accepted, and completing without uploading is refused', async () => {
		await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose: 'KYC', mime: 'application/pdf', sizeBytes: 1000 })
			.expect(400);
		const link = await request(t.http)
			.post('/v1/files/upload-url')
			.set(owner.auth)
			.send({ purpose: 'KYC', mime: 'image/png', sizeBytes: 1000 })
			.expect(200);
		const res = await request(t.http)
			.post(`/v1/files/${link.body.fileId}/complete`)
			.set(owner.auth)
			.expect(422);
		expect(res.body.error.code).toBe('UPLOAD_MISSING');
	});

	it("someone else's photo is 404 — for viewing and for completing", async () => {
		const id = await upload('KYC', await photoWithGps());
		await files.processUpload(id);
		await expectNotYours(t, 'get', `/v1/files/${id}`, intruder.accessToken);
		await expectNotYours(t, 'post', `/v1/files/${id}/complete`, intruder.accessToken);
	});

	it('processing the same upload twice is harmless', async () => {
		const id = await upload('KYC', await photoWithGps());
		expect(await files.processUpload(id)).toBe('READY');
		expect(await files.processUpload(id)).toBe('SKIPPED');
	});
});
