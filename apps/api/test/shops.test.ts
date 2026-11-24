/**
 * "Open your shop" + staff verification (tasks 2.4, 2.5; docs/plan/05 §4).
 */
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hmac } from '../src/common/crypto.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { photo, uploadPhoto } from './helpers/files.js';

const CNIC = '35202-1234567-3';
const IN_AREA = { lat: 31.52, lng: 74.35 };
const CHECKLIST = {
	cnicClear: true,
	cnicMatchesTyped: true,
	adult: true,
	selfieMatchesCnic: true,
	shopPhotoAtPin: true,
	signboardMatches: true,
	notDuplicateOrBanned: true,
};

describe('shop onboarding and verification', () => {
	let t: TestApp;
	let owner: Awaited<ReturnType<typeof loginAs>>;
	let districtId: string;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		districtId = (await createDistrict(t.prisma)).id;
		owner = await loginAs(t, '03001110001', 'SHOP_OWNER');
	});

	const start = (auth = owner.auth, body: object = {}) =>
		request(t.http)
			.post('/v1/shop/onboarding')
			.set(auth)
			.send({
				name: 'Ali Kiryana Store',
				shopType: 'GROCERY',
				landmarkText: 'Near Jamia Masjid, Ward 5',
				...IN_AREA,
				...body,
			});

	const details = (auth = owner.auth, body: object = {}) =>
		request(t.http)
			.patch('/v1/shop/onboarding')
			.set(auth)
			.send({
				cnic: CNIC,
				fullNameOnCnic: 'Muhammad Ali',
				dateOfBirth: '1990-05-10',
				payout: { method: 'JAZZCASH', accountTitle: 'Muhammad Ali', accountNumber: '0300 7654321' },
				hours: [{ weekday: 1, opensAt: '09:00', closesAt: '21:00' }],
				...body,
			});

	async function attachAll(auth = owner.auth) {
		for (const docType of ['CNIC_FRONT', 'CNIC_BACK', 'SELFIE_WITH_CNIC', 'SHOP_FRONT']) {
			const fileId = await uploadPhoto(t, auth, 'KYC');
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(auth)
				.send({ docType, fileId })
				.expect(200);
		}
	}

	/** A complete, submitted application. */
	async function submitted(auth = owner.auth, cnic = CNIC) {
		await start(auth).expect(201);
		await details(auth, { cnic }).expect(200);
		await attachAll(auth);
		return request(t.http).post('/v1/shop/onboarding/submit').set(auth).expect(200);
	}

	describe('owner: open your shop (2.4)', () => {
		it('starts a draft inside the service area and lists what is still missing', async () => {
			await request(t.http)
				.get('/v1/shop')
				.set(owner.auth)
				.expect(200, { shop: null, verification: null });
			const outside = await start(owner.auth, { lat: 24.86, lng: 67.0 }).expect(422);
			expect(outside.body.error.code).toBe('OUTSIDE_SERVICE_AREA');

			const res = await start().expect(201);
			expect(res.body.shop).toMatchObject({
				name: 'Ali Kiryana Store',
				status: 'PENDING_VERIFICATION',
				districtId,
			});
			expect(res.body.verification).toMatchObject({ status: 'DRAFT', attempt: 1 });
			expect(res.body.verification.missing).toEqual(
				expect.arrayContaining(['cnic', 'photo:CNIC_FRONT', 'photo:SHOP_FRONT', 'payout']),
			);
			expect((await start().expect(409)).body.error.code).toBe('SHOP_EXISTS');
			const me = await request(t.http).get('/v1/me').set(owner.auth).expect(200);
			expect(me.body.roles).toContain('SHOP_OWNER');
		});

		it('keeps CNIC and payout numbers secret: encrypted at rest, masked in every answer', async () => {
			await start().expect(201);
			const res = await details().expect(200);
			expect(res.body.verification).toMatchObject({
				cnicMasked: '35202-*****67-3',
				fullNameOnCnic: 'Muhammad Ali',
				dateOfBirth: '1990-05-10',
				payout: { method: 'JAZZCASH', accountLast4: '4321' },
			});
			expect(JSON.stringify(res.body)).not.toMatch(/3520212345673|1234567|7654321/);
			expect(res.body.shop.hours).toEqual([
				{ weekday: 1, opensAt: '09:00', closesAt: '21:00', closed: false },
			]);
			const row = await t.prisma.verificationRequest.findFirstOrThrow();
			expect(Buffer.from(row.cnicEnc as Uint8Array).toString('latin1')).not.toContain(
				'3520212345673',
			);
			const payout = await t.prisma.payoutAccount.findFirstOrThrow();
			expect(Buffer.from(payout.accountNumberEnc).toString('latin1')).not.toContain('7654321');
		});

		it('validates details: CNIC format, payout number per method, hours', async () => {
			await start().expect(201);
			await details(owner.auth, { cnic: '12345' }).expect(400);
			await details(owner.auth, {
				payout: { method: 'BANK', accountTitle: 'Muhammad Ali', accountNumber: 'abc' },
			}).expect(400);
			await details(owner.auth, {
				payout: { method: 'OFFICE', accountTitle: 'Muhammad Ali' },
			}).expect(200);
			await details(owner.auth, { hours: [{ weekday: 2, opensAt: null, closesAt: null }] }).expect(
				400,
			);
		});

		it("only my own KYC photos can be attached (someone else's → 404; product photo → 422)", async () => {
			await start().expect(201);
			const other = await loginAs(t, '03001110002');
			const theirs = await uploadPhoto(t, other.auth, 'KYC');
			const res = await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'CNIC_FRONT', fileId: theirs })
				.expect(404);
			expect(res.body.error.code).toBe('FILE_NOT_FOUND');
			const product = await uploadPhoto(t, owner.auth, 'PRODUCT_IMAGE');
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'CNIC_FRONT', fileId: product })
				.expect(422);
		});

		it('cannot submit until complete; under-18 and shop photos without a location are refused', async () => {
			await start().expect(201);
			const early = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(owner.auth)
				.expect(422);
			expect(early.body.error).toMatchObject({ code: 'VERIFICATION_INCOMPLETE' });
			expect(early.body.error.details.missing).toContain('cnic');

			await details(owner.auth, {
				dateOfBirth: new Date(Date.now() - 16 * 365 * 86_400_000).toISOString().slice(0, 10),
			}).expect(200);
			await attachAll();
			expect(
				(await request(t.http).post('/v1/shop/onboarding/submit').set(owner.auth).expect(422)).body
					.error.code,
			).toBe('UNDERAGE');

			await details(owner.auth).expect(200);
			const noGps = await uploadPhoto(t, owner.auth, 'KYC', await photo(null));
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'SHOP_FRONT', fileId: noGps })
				.expect(200);
			const res = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(owner.auth)
				.expect(422);
			expect(res.body.error.details.missing).toContain('shopPhotoLocation');
			// The phone's own GPS taken with the photo is accepted when the photo has none.
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({
					docType: 'SHOP_FRONT',
					fileId: noGps,
					capturedLat: 31.52,
					capturedLng: 74.35,
					capturedAt: new Date().toISOString(),
				})
				.expect(200);
			await request(t.http).post('/v1/shop/onboarding/submit').set(owner.auth).expect(200);
		});

		it('a submitted application is locked and announced to staff (outbox event)', async () => {
			const res = await submitted();
			expect(res.body.verification).toMatchObject({ status: 'SUBMITTED', missing: [] });
			expect((await details().expect(409)).body.error.code).toBe('VERIFICATION_LOCKED');
			const event = await t.prisma.outboxEvent.findFirst({
				where: { eventType: 'shop.verification.submitted' },
			});
			expect(event?.aggregateId).toBe(res.body.shop.id);
		});

		it('one CNIC = one shop, and a banned CNIC is refused', async () => {
			await submitted();
			const second = await loginAs(t, '03001110002', 'SHOP_OWNER');
			await start(second.auth).expect(201);
			await details(second.auth).expect(200);
			await attachAll(second.auth);
			const dup = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(second.auth)
				.expect(409);
			expect(dup.body.error.code).toBe('CNIC_IN_USE');

			const third = await loginAs(t, '03001110003', 'SHOP_OWNER');
			await t.prisma.bannedIdentity.create({
				data: {
					cnicHmac: hmac(process.env.CNIC_HMAC_SECRET as string, '3740512345671'),
					reason: 'fraud',
				},
			});
			await start(third.auth).expect(201);
			await details(third.auth, { cnic: '37405-1234567-1' }).expect(200);
			await attachAll(third.auth);
			const res = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(third.auth)
				.expect(403);
			expect(res.body.error.code).toBe('CNIC_BLOCKED');
		});
	});

	describe('M2 review fixes', () => {
		it('a photo the server rejected asks for a new photo (not "still being checked")', async () => {
			await start().expect(201);
			const tiny = await sharp({
				create: { width: 20, height: 20, channels: 3, background: '#888' },
			})
				.jpeg()
				.toBuffer();
			const fileId = await uploadPhoto(t, owner.auth, 'KYC', tiny);
			const res = await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'CNIC_FRONT', fileId })
				.expect(422);
			expect(res.body.error.code).toBe('FILE_REJECTED');
		});

		it('a photo rejected after it was attached shows up as a photo to retake', async () => {
			await start().expect(201);
			const fileId = await uploadPhoto(t, owner.auth, 'KYC');
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'CNIC_BACK', fileId })
				.expect(200);
			await t.prisma.file.update({ where: { id: fileId }, data: { status: 'REJECTED' } });
			const mine = await request(t.http).get('/v1/shop').set(owner.auth).expect(200);
			expect(mine.body.verification.missing).toContain('photo:CNIC_BACK');
			expect(mine.body.verification.missing).not.toContain('photoProcessing:CNIC_BACK');
		});

		it('two "start shop" taps at once: one shop, the other gets SHOP_EXISTS (not a 500)', async () => {
			const results = await Promise.all([start(), start()]);
			expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
			expect(await t.prisma.shop.count()).toBe(1);
		});

		it('after fixing a needs-info request, the old note is cleared from the application', async () => {
			const app = await submitted();
			const id = app.body.verification.id;
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await request(t.http).post(`/v1/admin/verifications/${id}/claim`).set(ops.auth).expect(200);
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/needs-info`)
				.set(ops.auth)
				.send({ items: ['Selfie is dark'], note: 'Retake in daylight' })
				.expect(200);
			await request(t.http).post('/v1/shop/onboarding/submit').set(owner.auth).expect(200);
			const detail = await request(t.http)
				.get(`/v1/admin/verifications/${id}`)
				.set(ops.auth)
				.expect(200);
			expect(detail.body).toMatchObject({
				status: 'SUBMITTED',
				decisionReason: null,
				decisionDetails: null,
				decidedAt: null,
			});
		});

		it('the queue pages through results and ignores a malformed cursor', async () => {
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await submitted();
			const second = await loginAs(t, '03001110002', 'SHOP_OWNER');
			await submitted(second.auth, '37405-7654321-9');
			const first = await request(t.http)
				.get('/v1/admin/verifications?limit=1')
				.set(ops.auth)
				.expect(200);
			expect(first.body.items).toHaveLength(1);
			const next = await request(t.http)
				.get(`/v1/admin/verifications?limit=1&cursor=${first.body.nextCursor}`)
				.set(ops.auth)
				.expect(200);
			expect(next.body.items).toHaveLength(1);
			expect(next.body.items[0].id).not.toBe(first.body.items[0].id);
			await request(t.http)
				.get('/v1/admin/verifications?cursor=not-a-uuid')
				.set(ops.auth)
				.expect(200);
		});
	});

	describe('staff: verification queue (2.5)', () => {
		const queue = (auth: Record<string, string>) =>
			request(t.http).get('/v1/admin/verifications').set(auth);

		it('needs the KYC permission; app users and SUPPORT are refused', async () => {
			await submitted();
			await queue(owner.auth).expect(401);
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			await queue(support.auth).expect(403);
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			const res = await queue(ops.auth).expect(200);
			expect(res.body.items).toHaveLength(1);
			expect(res.body.items[0]).toMatchObject({
				status: 'SUBMITTED',
				subjectType: 'SHOP',
				subjectName: 'Ali Kiryana Store',
				reviewer: null,
			});
		});

		it('staff limited to another district cannot see or act on the application', async () => {
			const app = await submitted();
			const other = await createDistrict(t.prisma, 'other-district');
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await t.prisma.adminUser.update({
				where: { id: ops.adminId },
				data: { districtIds: [other.id] },
			});
			const scoped = await loginAdminAgain(ops);
			expect((await queue(scoped).expect(200)).body.items).toEqual([]);
			await request(t.http)
				.get(`/v1/admin/verifications/${app.body.verification.id}`)
				.set(scoped)
				.expect(404);
			await request(t.http)
				.post(`/v1/admin/verifications/${app.body.verification.id}/claim`)
				.set(scoped)
				.expect(404);
		});

		it('claim locks the case for one reviewer; only the claimer decides, with the full checklist', async () => {
			const app = await submitted();
			const id = app.body.verification.id;
			const a = await loginAdmin(t, 'a@qareebgo.test', 'OPS');
			const b = await loginAdmin(t, 'b@qareebgo.test', 'OPS');
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(a.auth)
				.send({ checklist: CHECKLIST })
				.expect(409);

			const claimed = await request(t.http)
				.post(`/v1/admin/verifications/${id}/claim`)
				.set(a.auth)
				.expect(200);
			expect(claimed.body).toMatchObject({ status: 'UNDER_REVIEW', claimedByMe: true });
			expect(claimed.body.checks).toMatchObject({
				ageYears: expect.any(Number),
				cnicBanned: false,
				cnicUsedByOtherShops: 0,
				shopPhotoInServiceArea: true,
				pinInServiceArea: true,
				payoutTitleMatchesCnicName: true,
			});
			expect(claimed.body.checks.shopPhotoDistanceMeters).toBeLessThan(200);
			expect(
				(await request(t.http).post(`/v1/admin/verifications/${id}/claim`).set(b.auth).expect(409))
					.body.error.code,
			).toBe('ALREADY_CLAIMED');
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(b.auth)
				.send({ checklist: CHECKLIST })
				.expect(409);
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(a.auth)
				.send({ checklist: { ...CHECKLIST, adult: undefined } })
				.expect(422); // CHECKLIST_INCOMPLETE — each kind of application has its own list

			// A lapsed claim (30 minutes) can be taken over.
			await t.prisma.verificationRequest.update({
				where: { id },
				data: { claimedAt: new Date(Date.now() - 31 * 60_000) },
			});
			await request(t.http).post(`/v1/admin/verifications/${id}/claim`).set(b.auth).expect(200);
			const approved = await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(b.auth)
				.send({ checklist: CHECKLIST })
				.expect(200);
			expect(approved.body.status).toBe('APPROVED');

			const shop = await request(t.http).get('/v1/shop').set(owner.auth).expect(200);
			expect(shop.body.shop.status).toBe('ACTIVE');
			// The approved shop can now use shop features (checked in the database, not the token).
			await request(t.http)
				.post('/v1/catalog/suggest-category')
				.set(owner.auth)
				.send({ text: 'cheeni' })
				.expect(200);
			const actions = (await t.prisma.auditLog.findMany()).map((r) => r.action);
			expect(actions).toEqual(expect.arrayContaining(['kyc.claim', 'kyc.approve']));
			expect(
				await t.prisma.outboxEvent.count({ where: { eventType: 'shop.verification.approved' } }),
			).toBe(1);
		});

		it('needs-info: the owner sees what to fix, edits and resubmits', async () => {
			const app = await submitted();
			const id = app.body.verification.id;
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await request(t.http).post(`/v1/admin/verifications/${id}/claim`).set(ops.auth).expect(200);
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/needs-info`)
				.set(ops.auth)
				.send({ items: ['CNIC back photo is blurry'], note: 'Please retake in daylight' })
				.expect(200);
			const mine = await request(t.http).get('/v1/shop').set(owner.auth).expect(200);
			expect(mine.body.verification).toMatchObject({
				status: 'NEEDS_INFO',
				needsInfoItems: ['CNIC back photo is blurry'],
				decisionReason: 'Please retake in daylight',
			});
			const fileId = await uploadPhoto(t, owner.auth, 'KYC');
			await request(t.http)
				.put('/v1/shop/onboarding/documents')
				.set(owner.auth)
				.send({ docType: 'CNIC_BACK', fileId })
				.expect(200);
			const again = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(owner.auth)
				.expect(200);
			expect(again.body.verification.status).toBe('SUBMITTED');
		});

		it('rejection: reason shown, re-apply only after 7 days as a new attempt with history kept', async () => {
			const app = await submitted();
			const id = app.body.verification.id;
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await request(t.http).post(`/v1/admin/verifications/${id}/claim`).set(ops.auth).expect(200);
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/reject`)
				.set(ops.auth)
				.send({ reasonCode: 'SHOP_NOT_FOUND_AT_LOCATION', reason: 'No shop at this location' })
				.expect(200);
			const mine = await request(t.http).get('/v1/shop').set(owner.auth).expect(200);
			expect(mine.body.verification).toMatchObject({
				status: 'REJECTED',
				decisionCode: 'SHOP_NOT_FOUND_AT_LOCATION',
			});
			expect(mine.body.verification.reapplyAfter).toBeTruthy();
			const soon = await request(t.http)
				.post('/v1/shop/onboarding/reapply')
				.set(owner.auth)
				.expect(409);
			expect(soon.body.error.code).toBe('REAPPLY_TOO_SOON');

			await t.prisma.verificationRequest.update({
				where: { id },
				data: { decidedAt: new Date(Date.now() - 8 * 86_400_000) },
			});
			const fresh = await request(t.http)
				.post('/v1/shop/onboarding/reapply')
				.set(owner.auth)
				.expect(200);
			expect(fresh.body.verification).toMatchObject({
				status: 'DRAFT',
				attempt: 2,
				cnicMasked: '35202-*****67-3',
			});
			await attachAll();
			const resubmitted = await request(t.http)
				.post('/v1/shop/onboarding/submit')
				.set(owner.auth)
				.expect(200);
			const detail = await request(t.http)
				.get(`/v1/admin/verifications/${resubmitted.body.verification.id}`)
				.set(ops.auth)
				.expect(200);
			expect(detail.body.history).toEqual([
				expect.objectContaining({ attempt: 1, status: 'REJECTED' }),
			]);
		});

		it('KYC photos: watermarked copy only, every view audited; full CNIC only on audited reveal', async () => {
			const app = await submitted();
			const id = app.body.verification.id;
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			const detail = await request(t.http)
				.get(`/v1/admin/verifications/${id}`)
				.set(ops.auth)
				.expect(200);
			expect(detail.body.cnicMasked).toBe('35202-*****67-3');
			expect(JSON.stringify(detail.body)).not.toMatch(/3520212345673|1234567-3/);
			const doc = detail.body.documents[0];
			const image = await request(t.http)
				.get(`/v1/admin/verifications/${id}/documents/${doc.id}/image`)
				.set(ops.auth)
				.buffer(true)
				.parse((res, cb) => {
					const chunks: Buffer[] = [];
					res.on('data', (c: Buffer) => chunks.push(c));
					res.on('end', () => cb(null, Buffer.concat(chunks)));
				})
				.expect(200);
			expect(image.headers['content-type']).toBe('image/jpeg');
			expect(image.headers['cache-control']).toBe('no-store');
			const meta = await sharp(image.body as Buffer).metadata();
			expect(meta.format).toBe('jpeg');
			const views = await t.prisma.auditLog.findMany({ where: { action: 'kyc.document.view' } });
			expect(views).toHaveLength(1);
			expect(views[0]).toMatchObject({ actorId: ops.adminId, entityId: doc.id });

			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			await request(t.http)
				.get(`/v1/admin/verifications/${id}/documents/${doc.id}/image`)
				.set(support.auth)
				.expect(403);

			const reveal = await request(t.http)
				.post(`/v1/admin/verifications/${id}/reveal-cnic`)
				.set(ops.auth)
				.expect(200);
			expect(reveal.body.cnic).toBe(CNIC);
			expect(await t.prisma.auditLog.count({ where: { action: 'kyc.cnic.reveal' } })).toBe(1);
		});
	});

	/** Re-login so a changed district scope is in the new token. */
	async function loginAdminAgain(admin: { adminId: string }) {
		const row = await t.prisma.adminUser.findUniqueOrThrow({ where: { id: admin.adminId } });
		await t.redis.client.del(...(await t.redis.client.keys('admin:totp:used:*')));
		const step1 = await request(t.http)
			.post('/v1/admin/auth/login')
			.send({ email: row.email, password: 'correct-horse-battery-staple' })
			.expect(200);
		const { decrypt } = await import('../src/common/crypto.js');
		const secret = decrypt(
			process.env.DATA_ENCRYPTION_KEY as string,
			row.totpSecretEnc as Uint8Array,
		);
		const { generate } = await import('otplib');
		const step2 = await request(t.http)
			.post('/v1/admin/auth/totp')
			.send({ challengeToken: step1.body.challengeToken, code: await generate({ secret }) })
			.expect(200);
		return { Authorization: `Bearer ${step2.body.accessToken as string}` };
	}
});
