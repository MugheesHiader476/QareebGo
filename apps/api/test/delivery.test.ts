/**
 * M4 — Delivery: rider onboarding & KYC (4.1), online & location (4.2), dispatch waves and the
 * accept race (4.3), fees (4.4), pickup/drop proofs and the return flow (4.5), staff tools (4.8).
 * Acceptance: 20 parallel accepts → exactly one winner; wave expansion tested with a fake clock.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { DispatchService } from '../src/delivery/dispatch.service.js';
import { EventBus } from '../src/events/event-bus.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { addLegacySecondRole } from './helpers/catalog.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { photo, uploadPhoto } from './helpers/files.js';
import { BUYER_POINT, SHOP_POINT, setupMarket } from './helpers/market.js';

/** ~0.6 km, ~5 km and ~12 km north of the shop (all inside the test service area). */
const NEAR = { lat: 31.5255, lng: 74.35 };
const FIVE_KM = { lat: 31.565, lng: 74.35 };
const TWELVE_KM = { lat: 31.628, lng: 74.35 };

const RIDER_CHECKLIST = {
	cnicClear: true,
	cnicMatchesTyped: true,
	adult: true,
	selfieMatchesCnic: true,
	licenceValid: true,
	vehicleMatchesRegistration: true,
	plateReadable: true,
	emergencyContactCalled: true,
	notDuplicateOrBanned: true,
};

type Rider = Awaited<ReturnType<typeof loginAs>> & { riderId: string };

describe('delivery (M4)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	let phoneNo = 0;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
		phoneNo = 0;
	});

	const nextPhone = () => `0300222${String(++phoneNo).padStart(4, '0')}`;

	async function ping(r: { auth: Record<string, string> }, at: { lat: number; lng: number }) {
		await request(t.http)
			.post('/v1/rider/location')
			.set(r.auth)
			.send({ points: [{ ...at, at: new Date().toISOString() }] })
			.expect(200);
	}

	/** An approved rider, online at `at` (set up directly; the KYC flow has its own test). */
	async function rider(
		at = NEAR,
		data: Partial<{ vehicleClass: 'BIKE' | 'RICKSHAW' | 'PICKUP'; cashInHandPaisa: bigint }> = {},
		phone = nextPhone(),
		/** Pre-D-082 data: this person already has another account type (legacy two-role account). */
		legacySecondRole = false,
	): Promise<Rider> {
		const u = await loginAs(t, phone, legacySecondRole ? undefined : 'RIDER');
		await t.prisma.user.update({
			where: { id: u.userId },
			data: { fullName: `Rider ${phone.slice(-2)}` },
		});
		const existing = await t.prisma.riderProfile.findUnique({ where: { userId: u.userId } });
		const r =
			existing ??
			(await t.prisma.riderProfile.create({
				data: {
					userId: u.userId,
					districtId: m.district.id,
					vehicleClass: data.vehicleClass ?? 'BIKE',
					vehicleNumber: 'LEB-1234',
					status: 'ACTIVE',
					cashInHandPaisa: data.cashInHandPaisa ?? 0n,
				},
			}));
		const hasRider = await t.prisma.userRole.count({ where: { userId: u.userId, role: 'RIDER' } });
		if (legacySecondRole && !hasRider) await addLegacySecondRole(t.prisma, u.userId, 'RIDER');
		await request(t.http)
			.post('/v1/rider/availability')
			.set(u.auth)
			.send({ online: true })
			.expect(204);
		await ping(u, at);
		return { ...u, riderId: r.id };
	}

	/** Placed → accepted (→ packed). */
	async function order(packed = true) {
		const oil = await m.product('cooking-oil', { stockMode: 'TRACKED', stockQty: 10 });
		const q = await request(t.http)
			.post('/v1/checkout/quote')
			.set(m.buyer.auth)
			.send({
				shopId: m.shop.id,
				items: [{ productId: oil.id, quantity: 2 }],
				addressId: m.addressId,
			})
			.expect(200);
		const o = await request(t.http)
			.post('/v1/orders')
			.set(m.buyer.auth)
			.set('Idempotency-Key', `key-${q.body.quoteId}`)
			.send({ quoteId: q.body.quoteId, paymentMethod: 'COD' })
			.expect(201);
		await request(t.http)
			.post(`/v1/shop/orders/${o.body.id}/accept`)
			.set(m.owner.auth)
			.send({ prepMinutes: 15 })
			.expect(200);
		if (packed)
			await request(t.http)
				.post(`/v1/shop/orders/${o.body.id}/ready`)
				.set(m.owner.auth)
				.expect(200);
		return { id: o.body.id as string, totalPaisa: o.body.totalPaisa as number, productId: oil.id };
	}

	const requestRider = (orderId: string, body: Record<string, unknown> = {}, auth = m.owner.auth) =>
		request(t.http)
			.post(`/v1/shop/orders/${orderId}/request-rider`)
			.set(auth)
			.send({ sizeClass: 'M', ...body });
	const offers = async (r: Rider) =>
		(await request(t.http).get('/v1/rider/offers').set(r.auth).expect(200)).body.items as {
			deliveryId: string;
			riderFeePaisa: number;
			cashToCollectPaisa: number;
		}[];
	const accept = (r: Rider, deliveryId: string) =>
		request(t.http)
			.post(`/v1/deliveries/${deliveryId}/accept`)
			.set(r.auth)
			.set('Idempotency-Key', `accept-${deliveryId}-${r.riderId}`);
	const delivery = (orderId: string) => t.prisma.delivery.findUniqueOrThrow({ where: { orderId } });
	/** The worker's wave timer, fired by the test ("fake clock"). */
	const fireWave = async (deliveryId: string, wave: number) => {
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
		await t.app.get(DispatchService).onWaveTimer({
			timer: 'dispatch.wave',
			entityId: deliveryId,
			version: 0,
			data: { wave, since: (d.searchingSince as Date).toISOString() },
		});
	};
	async function drainOutbox() {
		const bus = t.app.get(EventBus);
		const rows = await t.prisma.outboxEvent.findMany({
			where: { publishedAt: null },
			orderBy: { id: 'asc' },
		});
		for (const r of rows) {
			await bus.dispatch({
				eventId: r.id,
				aggregateType: r.aggregateType,
				aggregateId: r.aggregateId,
				eventType: r.eventType,
				payload: r.payload as Record<string, unknown>,
				occurredAt: r.createdAt.toISOString(),
			});
			await t.prisma.outboxEvent.update({ where: { id: r.id }, data: { publishedAt: new Date() } });
		}
	}

	// ───────────────────────────── 4.1 onboarding ─────────────────────────────

	describe('rider onboarding & KYC (4.1)', () => {
		it('apply → photos incl. driving licence → submit → owner approves → rider can go online', async () => {
			const u = await loginAs(t, nextPhone(), 'RIDER');
			await request(t.http)
				.post('/v1/rider/availability')
				.set(u.auth)
				.send({ online: true })
				.expect(404);
			const created = await request(t.http)
				.post('/v1/rider/onboarding')
				.set(u.auth)
				.send({ vehicleClass: 'BIKE', ...NEAR })
				.expect(201);
			expect(created.body.rider).toMatchObject({
				status: 'PENDING_VERIFICATION',
				vehicleClass: 'BIKE',
			});
			await request(t.http)
				.post('/v1/rider/onboarding')
				.set(u.auth)
				.send({ vehicleClass: 'BIKE', ...NEAR })
				.expect(409);

			const missing = await request(t.http)
				.post('/v1/rider/onboarding/submit')
				.set(u.auth)
				.expect(422);
			// A driving licence is required for every vehicle (owner decision).
			expect(missing.body.error.details.missing).toEqual(
				expect.arrayContaining([
					'vehicleNumber',
					'cnic',
					'emergencyContact',
					'photo:DRIVING_LICENSE',
					'photo:VEHICLE_PHOTO',
				]),
			);
			await request(t.http)
				.patch('/v1/rider/onboarding')
				.set(u.auth)
				.send({
					vehicleNumber: 'leb-4321',
					cnic: '35202-1234567-3',
					fullNameOnCnic: 'Ahmad Ali',
					dateOfBirth: '1995-04-01',
					emergencyContactName: 'Bilal',
					emergencyContactPhone: '03009998888',
				})
				.expect(200);
			for (const docType of [
				'CNIC_FRONT',
				'CNIC_BACK',
				'SELFIE_WITH_CNIC',
				'DRIVING_LICENSE',
				'VEHICLE_REGISTRATION',
				'VEHICLE_PHOTO',
			]) {
				const fileId = await uploadPhoto(t, u.auth, 'KYC', await photo(NEAR));
				await request(t.http)
					.put('/v1/rider/onboarding/documents')
					.set(u.auth)
					.send({ docType, fileId })
					.expect(200);
			}
			const sent = await request(t.http)
				.post('/v1/rider/onboarding/submit')
				.set(u.auth)
				.expect(200);
			expect(sent.body.verification).toMatchObject({
				status: 'SUBMITTED',
				cnicMasked: expect.stringMatching(/\*/),
			});
			expect(sent.body.rider.vehicleNumber).toBe('LEB-4321');
			// Not approved yet → cannot go online.
			expect(
				(
					await request(t.http)
						.post('/v1/rider/availability')
						.set(u.auth)
						.send({ online: true })
						.expect(422)
				).body.error.code,
			).toBe('NOT_APPROVED');

			// The owner reviews it in the same queue as shops (Rider tab).
			const staff = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			const queue = await request(t.http)
				.get('/v1/admin/verifications?subject=RIDER')
				.set(staff.auth)
				.expect(200);
			expect(queue.body.items).toHaveLength(1);
			expect(queue.body.items[0]).toMatchObject({
				subjectType: 'RIDER',
				subjectName: expect.stringContaining('BIKE'),
			});
			const shopsOnly = await request(t.http)
				.get('/v1/admin/verifications')
				.set(staff.auth)
				.expect(200);
			expect(shopsOnly.body.items).toHaveLength(0);
			const id = queue.body.items[0].id;
			const detail = await request(t.http)
				.post(`/v1/admin/verifications/${id}/claim`)
				.set(staff.auth)
				.expect(200);
			expect(detail.body).toMatchObject({
				subjectType: 'RIDER',
				shop: null,
				rider: { vehicleNumber: 'LEB-4321', emergencyContactPhone: '+923009998888' },
			});
			expect(detail.body.checklist).toContain('licenceValid');
			// The shop checklist is not enough for a rider.
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(staff.auth)
				.send({
					checklist: {
						cnicClear: true,
						cnicMatchesTyped: true,
						adult: true,
						selfieMatchesCnic: true,
						shopPhotoAtPin: true,
						signboardMatches: true,
						notDuplicateOrBanned: true,
					},
				})
				.expect(422);
			await request(t.http)
				.post(`/v1/admin/verifications/${id}/approve`)
				.set(staff.auth)
				.send({ checklist: RIDER_CHECKLIST })
				.expect(200);
			const me = await request(t.http).get('/v1/rider').set(u.auth).expect(200);
			expect(me.body.rider).toMatchObject({
				status: 'ACTIVE',
				trustTier: 'NEW',
				maxParcelValuePaisa: 500_000,
				cashLimitPaisa: 1_000_000,
			});
			await request(t.http)
				.post('/v1/rider/availability')
				.set(u.auth)
				.send({ online: true })
				.expect(204);
			const outbox = await t.prisma.outboxEvent.findFirst({
				where: { eventType: 'rider.verification.approved' },
			});
			expect(outbox?.payload).toMatchObject({ userId: u.userId });
		});

		it('one CNIC = one rider account', async () => {
			const apply = async (phone: string) => {
				const u = await loginAs(t, phone, 'RIDER');
				await request(t.http)
					.post('/v1/rider/onboarding')
					.set(u.auth)
					.send({ vehicleClass: 'BIKE', ...NEAR })
					.expect(201);
				await request(t.http)
					.patch('/v1/rider/onboarding')
					.set(u.auth)
					.send({
						vehicleNumber: 'LEB-1',
						cnic: '35202-1234567-3',
						fullNameOnCnic: 'Same Person',
						dateOfBirth: '1990-01-01',
						emergencyContactName: 'Bilal',
						emergencyContactPhone: '03009998888',
					})
					.expect(200);
				for (const docType of [
					'CNIC_FRONT',
					'CNIC_BACK',
					'SELFIE_WITH_CNIC',
					'DRIVING_LICENSE',
					'VEHICLE_REGISTRATION',
					'VEHICLE_PHOTO',
				])
					await request(t.http)
						.put('/v1/rider/onboarding/documents')
						.set(u.auth)
						.send({ docType, fileId: await uploadPhoto(t, u.auth, 'KYC') })
						.expect(200);
				return u;
			};
			const first = await apply(nextPhone());
			await request(t.http).post('/v1/rider/onboarding/submit').set(first.auth).expect(200);
			const second = await apply(nextPhone());
			expect(
				(await request(t.http).post('/v1/rider/onboarding/submit').set(second.auth).expect(409))
					.body.error.code,
			).toBe('CNIC_IN_USE');
		});
	});

	// ───────────────────────────── 4.2 online & location ─────────────────────────────

	describe('online & location (4.2)', () => {
		it('location only while online; latest point + trail are kept; stale riders are not offered jobs', async () => {
			const r = await rider(NEAR);
			const p = await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } });
			expect(p).toMatchObject({ availability: 'ONLINE', lastLat: NEAR.lat });
			await request(t.http)
				.post('/v1/rider/availability')
				.set(r.auth)
				.send({ online: false })
				.expect(204);
			expect(
				(
					await request(t.http)
						.post('/v1/rider/location')
						.set(r.auth)
						.send({ points: [{ ...NEAR, at: new Date().toISOString() }] })
						.expect(409)
				).body.error.code,
			).toBe('NOT_ONLINE');

			await request(t.http)
				.post('/v1/rider/availability')
				.set(r.auth)
				.send({ online: true })
				.expect(204);
			// Last seen 5 minutes ago: phone off — not offered.
			await t.prisma.riderProfile.update({
				where: { id: r.riderId },
				data: { lastSeenAt: new Date(Date.now() - 5 * 60_000) },
			});
			const o = await order();
			await requestRider(o.id).expect(200);
			expect(await offers(r)).toHaveLength(0);
		});

		it('a rider over the cash limit cannot go online', async () => {
			const r = await rider(NEAR);
			await request(t.http)
				.post('/v1/rider/availability')
				.set(r.auth)
				.send({ online: false })
				.expect(204);
			await t.prisma.riderProfile.update({
				where: { id: r.riderId },
				data: { cashInHandPaisa: 1_500_000n },
			});
			expect(
				(
					await request(t.http)
						.post('/v1/rider/availability')
						.set(r.auth)
						.send({ online: true })
						.expect(422)
				).body.error.code,
			).toBe('CASH_LIMIT_EXCEEDED');
		});
	});

	// ───────────────────────────── 4.3 dispatch ─────────────────────────────

	describe('dispatch (4.3)', () => {
		it('waves widen 3 → 6 → 10 km → district with the (fake) clock, then NO_RIDER_FOUND; retry with a bonus', async () => {
			const far = await rider(FIVE_KM);
			const farther = await rider(TWELVE_KM);
			const o = await order();
			const res = await requestRider(o.id).expect(200);
			// Wave 0 (3 km) had nobody → skipped at once; the search is already in wave 1 (6 km).
			expect(res.body.delivery).toMatchObject({ status: 'SEARCHING', wave: 1, pickupCode: null });
			const d = await delivery(o.id);
			// Wave 0 (3 km) found nobody and moved straight on to wave 1 (6 km): the 5 km rider is asked.
			expect(d.currentWave).toBe(1);
			expect((await offers(far)).map((x) => x.deliveryId)).toEqual([d.id]);
			expect(await offers(farther)).toHaveLength(0);

			// 45 s later nobody answered: wave 2 (10 km) has nobody new → wave 3 (whole district).
			await fireWave(d.id, 2);
			expect((await delivery(o.id)).currentWave).toBe(3);
			expect(await offers(farther)).toHaveLength(1);

			// After the last wave and its answers' time → no rider found.
			await t.prisma.deliveryOffer.updateMany({
				where: { deliveryId: d.id },
				data: { expiresAt: new Date(Date.now() - 1000) },
			});
			await fireWave(d.id, 4);
			const shopView = await request(t.http)
				.get(`/v1/shop/orders/${o.id}`)
				.set(m.owner.auth)
				.expect(200);
			expect(shopView.body.delivery).toMatchObject({
				status: 'NO_RIDER_FOUND',
				canRetry: true,
				canCancel: true,
			});
			expect(shopView.body.actions).toContain('self_deliver');

			// A stale timer of the old search does nothing.
			await fireWave(d.id, 4);
			const before = d.riderFeePaisa;
			const again = await request(t.http)
				.post(`/v1/shop/orders/${o.id}/dispatch/retry`)
				.set(m.owner.auth)
				.send({ bumpPaisa: 5000 })
				.expect(200);
			expect(again.body.delivery).toMatchObject({ status: 'SEARCHING', bumpPaisa: 5000 });
			expect((await delivery(o.id)).riderFeePaisa).toBe(before + 5000n);
			// The new search asks the same riders again.
			expect(await offers(far)).toHaveLength(1);
		});

		it('20 riders accept at the same moment → exactly one gets the job', async () => {
			await t.prisma.appSetting.upsert({
				where: { key: 'dispatch' },
				create: {
					key: 'dispatch',
					value: {
						radiiKm: [3, 6, 10],
						offerTtlSeconds: 45,
						firstWaveSize: 25,
						laterWaveSize: 25,
						maxConcurrentJobs: 1,
					},
				},
				update: {
					value: {
						radiiKm: [3, 6, 10],
						offerTtlSeconds: 45,
						firstWaveSize: 25,
						laterWaveSize: 25,
						maxConcurrentJobs: 1,
					},
				},
			});
			// 21 logins from one test computer: lift the per-IP OTP limit for this test only.
			await t.prisma.appSetting.upsert({
				where: { key: 'auth.otp' },
				create: {
					key: 'auth.otp',
					value: {
						ttlSeconds: 300,
						maxAttempts: 5,
						resendAfterSeconds: 60,
						perPhonePer10Min: 3,
						perPhonePerDay: 10,
						perIpPerHour: 1000,
						perDevicePerDay: 1000,
					},
				},
				update: {
					value: {
						ttlSeconds: 300,
						maxAttempts: 5,
						resendAfterSeconds: 60,
						perPhonePer10Min: 3,
						perPhonePerDay: 10,
						perIpPerHour: 1000,
						perDevicePerDay: 1000,
					},
				},
			});
			t.app.get(SettingsService).clearCache();
			const riders: Rider[] = [];
			for (let i = 0; i < 20; i++)
				riders.push(await rider({ lat: NEAR.lat + i * 0.0002, lng: NEAR.lng }));
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			expect(await t.prisma.deliveryOffer.count({ where: { deliveryId: d.id } })).toBe(20);

			const results = await Promise.all(riders.map((r) => accept(r, d.id)));
			const statuses = results.map((r) => r.status);
			expect(statuses.filter((s) => s === 200)).toHaveLength(1);
			expect(statuses.filter((s) => s === 409)).toHaveLength(19);
			expect(
				results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'OFFER_TAKEN'),
			).toBe(true);

			const won = await delivery(o.id);
			expect(won.status).toBe('ASSIGNED');
			const winner = riders.find((r) => r.riderId === won.riderId) as Rider;
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: winner.riderId } }))
					.availability,
			).toBe('ON_JOB');
			const responses = await t.prisma.deliveryOffer.groupBy({
				by: ['response'],
				where: { deliveryId: d.id },
				_count: true,
			});
			expect(Object.fromEntries(responses.map((r) => [r.response, r._count]))).toEqual({
				ACCEPTED: 1,
				LOST: 19,
			});
			// Tapping accept again (lost response) is fine for the winner; the job is theirs.
			await accept(winner, d.id).expect(200);
			expect(await t.prisma.delivery.count({ where: { riderId: { not: null } } })).toBe(1);
		});

		it('riders are filtered: own shop, vehicle size, parcel value, cash to collect (D-067)', async () => {
			// A pre-D-082 account that is shop owner AND rider: never offered their own shop's job.
			const ownerRider = await rider(NEAR, {}, '03001110001', true);
			const bike = await rider(NEAR);
			const rickshaw = await rider(NEAR, { vehicleClass: 'RICKSHAW' });
			const carrying = await rider(NEAR, { cashInHandPaisa: 960_000n });

			const big = await order();
			await requestRider(big.id, { sizeClass: 'L' }).expect(200);
			const bigId = (await delivery(big.id)).id;
			expect(await offers(bike)).toHaveLength(0);
			expect((await offers(rickshaw)).map((x) => x.deliveryId)).toEqual([bigId]);
			expect(await offers(ownerRider)).toHaveLength(0);

			const pricey = await order();
			await requestRider(pricey.id, { declaredValuePaisa: 900_000 }).expect(200);
			expect((await offers(bike)).find((x) => x.deliveryId === (null as unknown))).toBeUndefined();
			expect(
				await t.prisma.deliveryOffer.count({ where: { delivery: { orderId: pricey.id } } }),
			).toBe(0);

			const cash = await order();
			const tooMuch = await requestRider(cash.id, {
				cashToCollectPaisa: cash.totalPaisa + 1,
			}).expect(422);
			expect(tooMuch.body.error.code).toBe('CASH_TOO_HIGH');
			await requestRider(cash.id, { cashToCollectPaisa: 50_000 }).expect(200);
			const cashId = (await delivery(cash.id)).id;
			// Rs 9,600 in hand + Rs 500 to collect > Rs 10,000 limit → not offered; the others are.
			expect((await offers(carrying)).map((x) => x.deliveryId)).not.toContain(cashId);
			expect((await offers(bike)).find((x) => x.deliveryId === cashId)?.cashToCollectPaisa).toBe(
				50_000,
			);
		});

		it('declining is free; a dropped job gets a strike and the search restarts; 3 strikes in 7 days suspend', async () => {
			const a = await rider(NEAR);
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/decline`)
				.set(a.auth)
				.send({ reasonCode: 'TOO_FAR' })
				.expect(204);
			expect(await offers(a)).toHaveLength(0);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: a.riderId } })).strikeCount,
			).toBe(0);

			for (let i = 0; i < 3; i++) {
				const b = await rider(NEAR, {}, '03002229999');
				const job = await order();
				await requestRider(job.id).expect(200);
				const dj = await delivery(job.id);
				await accept(b, dj.id).expect(200);
				await request(t.http)
					.post(`/v1/deliveries/${dj.id}/drop`)
					.set(b.auth)
					.send({ reasonCode: 'VEHICLE_PROBLEM' })
					.expect(204);
				const after = await delivery(job.id);
				expect(after).toMatchObject({ status: 'SEARCHING', riderId: null });
			}
			const b = await t.prisma.riderProfile.findFirstOrThrow({
				where: { user: { phoneE164: '+923002229999' } },
			});
			expect(b).toMatchObject({ status: 'SUSPENDED', availability: 'OFFLINE', strikeCount: 3 });
			expect(await t.prisma.outboxEvent.count({ where: { eventType: 'rider.suspended' } })).toBe(1);
		});
	});

	// ───────────────────────────── 4.5 proofs ─────────────────────────────

	describe('pickup & delivery proofs (4.5)', () => {
		it('full job: pickup code + photo → buyer sees rider, map and code → delivered at the pin with the code', async () => {
			const r = await rider(NEAR);
			const o = await order(false); // still packing
			const asked = await requestRider(o.id).expect(200);
			expect(asked.body.actions).not.toContain('request_rider');
			const d = await delivery(o.id);
			const job = await accept(r, d.id).expect(200);
			expect(job.body).toMatchObject({
				status: 'ASSIGNED',
				actions: ['arrived_pickup', 'pickup', 'drop'],
			});
			expect(job.body.buyer.phone).toBe('+923001110002');

			const shop = await request(t.http)
				.get(`/v1/shop/orders/${o.id}`)
				.set(m.owner.auth)
				.expect(200);
			expect(shop.body.delivery).toMatchObject({
				status: 'ASSIGNED',
				rider: { name: expect.any(String), vehicleNumber: 'LEB-1234' },
			});
			const code = shop.body.delivery.pickupCode as string;
			expect(code).toMatch(/^\d{4}$/);
			// Buyer: rider card, but no map and no delivery code before pickup.
			const early = await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200);
			expect(early.body.delivery).toMatchObject({
				status: 'ASSIGNED',
				riderLocation: null,
				rider: { verified: true },
			});
			expect(early.body.deliveryCode).toBeNull();

			const proof = await uploadPhoto(t, r.auth, 'PROOF', await photo(SHOP_POINT));
			// Not packed yet.
			expect(
				(
					await request(t.http)
						.post(`/v1/deliveries/${d.id}/pickup`)
						.set(r.auth)
						.send({ code, photoFileId: proof, ...SHOP_POINT })
						.expect(409)
				).body.error.code,
			).toBe('NOT_PACKED');
			await request(t.http).post(`/v1/shop/orders/${o.id}/ready`).set(m.owner.auth).expect(200);
			const wrong = await request(t.http)
				.post(`/v1/deliveries/${d.id}/pickup`)
				.set(r.auth)
				.send({ code: code === '0000' ? '1111' : '0000', photoFileId: proof, ...SHOP_POINT })
				.expect(422);
			expect(wrong.body.error).toMatchObject({ code: 'CODE_INVALID', details: { triesLeft: 4 } });
			const picked = await request(t.http)
				.post(`/v1/deliveries/${d.id}/pickup`)
				.set(r.auth)
				.send({ code, photoFileId: proof, ...SHOP_POINT })
				.expect(200);
			expect(picked.body.status).toBe('PICKED_UP');

			await ping(r, BUYER_POINT);
			const tracking = await request(t.http)
				.get(`/v1/orders/${o.id}`)
				.set(m.buyer.auth)
				.expect(200);
			expect(tracking.body).toMatchObject({
				status: 'OUT_FOR_DELIVERY',
				delivery: {
					status: 'PICKED_UP',
					riderLocation: { lat: BUYER_POINT.lat },
					dropPoint: BUYER_POINT,
				},
			});
			const buyerCode = tracking.body.deliveryCode as string;
			expect(buyerCode).toMatch(/^\d{4}$/);

			await request(t.http)
				.post(`/v1/deliveries/${d.id}/arrived-drop`)
				.set(r.auth)
				.send(BUYER_POINT)
				.expect(200);
			const atDrop = await uploadPhoto(t, r.auth, 'PROOF', await photo(BUYER_POINT));
			const far = await request(t.http)
				.post(`/v1/deliveries/${d.id}/deliver`)
				.set(r.auth)
				.send({ code: buyerCode, photoFileId: atDrop, ...NEAR })
				.expect(422);
			expect(far.body.error.code).toBe('TOO_FAR_FROM_DROP');
			const done = await request(t.http)
				.post(`/v1/deliveries/${d.id}/deliver`)
				.set(r.auth)
				.send({ code: buyerCode, photoFileId: atDrop, ...BUYER_POINT })
				.expect(200);
			expect(done.body).toMatchObject({ status: 'DELIVERED', actions: [], buyer: { phone: null } });

			const final = await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth).expect(200);
			expect(final.body.status).toBe('DELIVERED');
			expect(
				final.body.timeline.map(
					(e: { toStatus: string; actorType: string }) => `${e.toStatus}:${e.actorType}`,
				),
			).toEqual([
				'PLACED:BUYER',
				'CONFIRMED:SHOP',
				'READY_FOR_PICKUP:SHOP',
				'OUT_FOR_DELIVERY:RIDER',
				'DELIVERED:RIDER',
			]);
			// Buyer paid the shop directly (no cash for the rider) → payment not marked collected.
			expect(final.body.paymentStatus).toBe('PENDING');
			const profile = await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } });
			expect(profile).toMatchObject({
				availability: 'ONLINE',
				completedCount: 1,
				cashInHandPaisa: 0n,
			});
			expect(await t.prisma.proofPhoto.count({ where: { deliveryId: d.id } })).toBe(2);
			const earnings = await request(t.http).get('/v1/rider/earnings').set(r.auth).expect(200);
			expect(earnings.body.today).toEqual({ jobs: 1, feesPaisa: Number(d.riderFeePaisa) });
			const history = await request(t.http).get('/v1/rider/jobs').set(r.auth).expect(200);
			expect(history.body.items[0]).toMatchObject({ status: 'DELIVERED', cashCollectedPaisa: 0 });
		});

		it('cash job: the rider must collect exactly what the shop asked; it adds to cash in hand', async () => {
			const r = await rider(NEAR);
			const o = await order();
			await requestRider(o.id, { cashToCollectPaisa: o.totalPaisa }).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			const code = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth)).body
				.delivery.pickupCode;
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/pickup`)
				.set(r.auth)
				.send({ code, photoFileId: await uploadPhoto(t, r.auth, 'PROOF'), ...SHOP_POINT })
				.expect(200);
			const buyerCode = (await request(t.http).get(`/v1/orders/${o.id}`).set(m.buyer.auth)).body
				.deliveryCode;
			const photoId = await uploadPhoto(t, r.auth, 'PROOF');
			expect(
				(
					await request(t.http)
						.post(`/v1/deliveries/${d.id}/deliver`)
						.set(r.auth)
						.send({ code: buyerCode, photoFileId: photoId, ...BUYER_POINT })
						.expect(422)
				).body.error.code,
			).toBe('CASH_MISMATCH');
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/deliver`)
				.set(r.auth)
				.send({
					code: buyerCode,
					photoFileId: photoId,
					cashCollectedPaisa: o.totalPaisa,
					...BUYER_POINT,
				})
				.expect(200);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } }))
					.cashInHandPaisa,
			).toBe(BigInt(o.totalPaisa));
			expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).paymentStatus).toBe(
				'COLLECTED',
			);
		});

		it('buyer not available: only after waiting and 2 calls → back to the shop with the return code; stock comes back', async () => {
			const r = await rider(NEAR);
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			const pickupCode = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth))
				.body.delivery.pickupCode;
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/pickup`)
				.set(r.auth)
				.send({
					code: pickupCode,
					photoFileId: await uploadPhoto(t, r.auth, 'PROOF'),
					...SHOP_POINT,
				})
				.expect(200);
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/arrived-drop`)
				.set(r.auth)
				.send(BUYER_POINT)
				.expect(200);

			const early = await request(t.http)
				.post(`/v1/deliveries/${d.id}/fail`)
				.set(r.auth)
				.send({ reasonCode: 'BUYER_UNREACHABLE' })
				.expect(422);
			expect(early.body.error).toMatchObject({
				code: 'WAIT_FOR_BUYER',
				details: { callsNeeded: 2 },
			});
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/call-log`)
				.set(r.auth)
				.send({ callee: 'BUYER' })
				.expect(204);
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/call-log`)
				.set(r.auth)
				.send({ callee: 'BUYER' })
				.expect(204);
			await t.prisma.delivery.update({
				where: { id: d.id },
				data: { arrivedDropAt: new Date(Date.now() - 11 * 60_000) },
			});
			const failed = await request(t.http)
				.post(`/v1/deliveries/${d.id}/fail`)
				.set(r.auth)
				.send({ reasonCode: 'BUYER_UNREACHABLE' })
				.expect(200);
			expect(failed.body).toMatchObject({ status: 'RETURNING', actions: ['returned'] });

			const shop = await request(t.http)
				.get(`/v1/shop/orders/${o.id}`)
				.set(m.owner.auth)
				.expect(200);
			expect(shop.body.status).toBe('DELIVERY_FAILED');
			const returnCode = shop.body.delivery.returnCode as string;
			expect(returnCode).toMatch(/^\d{4}$/);
			expect(shop.body.delivery.pickupCode).toBeNull();
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/returned`)
				.set(r.auth)
				.send({ code: returnCode, ...SHOP_POINT })
				.expect(200);
			expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(
				'RETURNED',
			);
			expect(
				(await t.prisma.product.findUniqueOrThrow({ where: { id: o.productId } })).stockQty,
			).toBe(10);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } })).availability,
			).toBe('ONLINE');
		});

		it('cancelling the order stops the search and frees the rider (worker event)', async () => {
			const r = await rider(NEAR);
			const o = await order(false);
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/cancel`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OUT_OF_STOCK' })
				.expect(200);
			await drainOutbox();
			expect((await delivery(o.id)).status).toBe('CANCELLED');
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } })).availability,
			).toBe('ONLINE');
			expect(
				(await request(t.http).get('/v1/rider/jobs/active').set(r.auth).expect(200)).body.job,
			).toBeNull();
		});

		it('shop gives up the search and delivers itself', async () => {
			const o = await order();
			await requestRider(o.id).expect(200);
			// No rider online → straight to NO_RIDER_FOUND.
			expect((await delivery(o.id)).status).toBe('NO_RIDER_FOUND');
			const self = await request(t.http)
				.post(`/v1/shop/orders/${o.id}/self-deliver`)
				.set(m.owner.auth)
				.expect(200);
			expect(self.body).toMatchObject({
				status: 'OUT_FOR_DELIVERY',
				fulfilment: 'SHOP_DELIVERY',
				delivery: { status: 'CANCELLED' },
			});
		});
	});

	// ───────────────────────────── cross-tenant ─────────────────────────────

	describe('nobody sees or touches another person’s job (rule 5)', () => {
		it('other riders, shops and buyers get 404', async () => {
			const r = await rider(NEAR);
			const other = await rider(FIVE_KM);
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			// `other` (5 km) was not offered wave 0 → cannot accept.
			await expectNotYours(t, 'post', `/v1/deliveries/${d.id}/decline`, other.accessToken, {});
			await accept(r, d.id).expect(200);
			for (const path of ['arrived-pickup', 'arrived-drop'])
				await expectNotYours(
					t,
					'post',
					`/v1/deliveries/${d.id}/${path}`,
					other.accessToken,
					SHOP_POINT,
				);
			// The code / photo steps (6.1 IDOR review): valid bodies, still 404 for another rider.
			const photoFileId = '00000000-0000-4000-8000-000000000001';
			const steps: [string, object][] = [
				['pickup', { code: '1234', photoFileId, ...SHOP_POINT }],
				['deliver', { code: '1234', photoFileId, ...SHOP_POINT }],
				['fail', { reasonCode: 'BUYER_UNREACHABLE' }],
				['returned', { code: '1234', ...SHOP_POINT }],
			];
			for (const [path, body] of steps)
				await expectNotYours(t, 'post', `/v1/deliveries/${d.id}/${path}`, other.accessToken, body);
			await expectNotYours(t, 'get', `/v1/rider/jobs/${d.id}`, other.accessToken);
			await expectNotYours(t, 'post', `/v1/deliveries/${d.id}/call-log`, other.accessToken, {
				callee: 'BUYER',
			});
			await expectNotYours(t, 'post', `/v1/deliveries/${d.id}/drop`, other.accessToken, {
				reasonCode: 'OTHER',
			});
			// The buyer is not a rider at all.
			await expectNotYours(t, 'get', `/v1/rider/jobs/${d.id}`, m.buyer.accessToken);
			// Another shop cannot request or cancel riders for this order.
			const otherOwner = await loginAs(t, '03001110005');
			await t.prisma.shop.create({
				data: {
					ownerUserId: otherOwner.userId,
					districtId: m.district.id,
					name: 'Other',
					slug: 'other-x',
					lat: 31.52,
					lng: 74.35,
					status: 'ACTIVE',
				},
			});
			await expectNotYours(
				t,
				'post',
				`/v1/shop/orders/${o.id}/request-rider`,
				otherOwner.accessToken,
				{ sizeClass: 'M' },
			);
			await expectNotYours(
				t,
				'post',
				`/v1/shop/orders/${o.id}/dispatch/cancel`,
				otherOwner.accessToken,
			);
		});
	});

	// ───────────────────────────── 4.4 / 4.8 staff ─────────────────────────────

	describe('staff tools (4.4, 4.8)', () => {
		it('riders board & map, manual assign, redispatch (no strike), suspend', async () => {
			const staff = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			const a = await rider(NEAR);
			const b = await rider(FIVE_KM);
			const list = await request(t.http)
				.get('/v1/admin/riders?availability=ONLINE')
				.set(staff.auth)
				.expect(200);
			expect(list.body.items).toHaveLength(2);
			expect(list.body.items[0].phoneMasked).toMatch(/\*/);
			expect(
				(await request(t.http).get('/v1/admin/riders/map').set(staff.auth).expect(200)).body.items,
			).toHaveLength(2);

			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await request(t.http)
				.post(`/v1/admin/deliveries/${d.id}/assign`)
				.set(staff.auth)
				.send({ riderId: b.riderId, reason: 'Closest free rider' })
				.expect(204);
			expect(await delivery(o.id)).toMatchObject({ status: 'ASSIGNED', riderId: b.riderId });
			expect(
				(await request(t.http).get('/v1/rider/jobs/active').set(b.auth).expect(200)).body.job
					.deliveryId,
			).toBe(d.id);

			await request(t.http)
				.post(`/v1/admin/deliveries/${d.id}/redispatch`)
				.set(staff.auth)
				.send({ reason: 'Rider phone off' })
				.expect(204);
			const again = await delivery(o.id);
			expect(again.status).toBe('SEARCHING');
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: b.riderId } })).strikeCount,
			).toBe(0);
			expect((await offers(a)).map((x) => x.deliveryId)).toContain(d.id);

			const detail = await request(t.http)
				.get(`/v1/admin/orders/${o.id}`)
				.set(staff.auth)
				.expect(200);
			expect(detail.body.delivery).toMatchObject({ status: 'SEARCHING', canAssign: true });
			expect(detail.body.delivery.offers.length).toBeGreaterThanOrEqual(2);

			const suspended = await request(t.http)
				.patch(`/v1/admin/riders/${a.riderId}`)
				.set(staff.auth)
				.send({ status: 'SUSPENDED', reason: 'Complaints' })
				.expect(200);
			expect(suspended.body).toMatchObject({ status: 'SUSPENDED', availability: 'OFFLINE' });
			const tier = await request(t.http)
				.patch(`/v1/admin/riders/${b.riderId}`)
				.set(staff.auth)
				.send({ trustTier: 'STANDARD', reason: '20 good jobs' })
				.expect(200);
			expect(tier.body).toMatchObject({ trustTier: 'STANDARD', cashLimitPaisa: 3_000_000 });
			// SUPPORT staff can look but not suspend.
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			await request(t.http)
				.patch(`/v1/admin/riders/${b.riderId}`)
				.set(support.auth)
				.send({ status: 'SUSPENDED', reason: 'x x x' })
				.expect(403);
		});

		it('fee rules: new prices close the old rule; the preview uses the same formula; quotes follow', async () => {
			const admin = await loginAdmin(t, 'super@qareebgo.test', 'SUPER_ADMIN');
			const empty = await request(t.http)
				.get(`/v1/admin/fee-rules?districtId=${m.district.id}`)
				.set(admin.auth)
				.expect(200);
			expect(empty.body.items).toEqual([]);
			expect(empty.body.defaults).toHaveLength(3);
			const rule = {
				vehicleClass: 'BIKE',
				basePaisa: 10_000,
				perKmPaisa: 3_000,
				minPaisa: 10_000,
				freeKm: 1,
				platformCutBps: 1000,
				nightSurchargeBps: 0,
			};
			const preview = await request(t.http)
				.post('/v1/admin/fee-rules/preview')
				.set(admin.auth)
				.send({ ...rule, distanceKm: 3 })
				.expect(200);
			// 100 + (3 − 1 free) × 30 = 160 PKR; platform 10 % = 16; rider 144.
			expect(preview.body).toMatchObject({
				feePaisa: 16_000,
				platformCutPaisa: 1_600,
				riderFeePaisa: 14_400,
			});
			await request(t.http)
				.post('/v1/admin/fee-rules')
				.set(admin.auth)
				.send({ districtId: m.district.id, ...rule })
				.expect(200);
			await request(t.http)
				.post('/v1/admin/fee-rules')
				.set(admin.auth)
				.send({ districtId: m.district.id, ...rule, basePaisa: 12_000 })
				.expect(200);
			expect(await t.prisma.deliveryFeeRule.count({ where: { districtId: m.district.id } })).toBe(
				2,
			);
			expect(
				await t.prisma.deliveryFeeRule.count({
					where: { districtId: m.district.id, validTo: null },
				}),
			).toBe(1);
			const ops = await loginAdmin(t, 'ops@qareebgo.test', 'OPS');
			await request(t.http)
				.post('/v1/admin/fee-rules')
				.set(ops.auth)
				.send({ districtId: m.district.id, ...rule })
				.expect(403);
			const oil = await m.product('cooking-oil');
			const q = await request(t.http)
				.post('/v1/checkout/quote')
				.set(m.buyer.auth)
				.send({
					shopId: m.shop.id,
					items: [{ productId: oil.id, quantity: 1 }],
					addressId: m.addressId,
				})
				.expect(200);
			expect(q.body.deliveryFeePaisa).toBeGreaterThanOrEqual(12_000);
		});
	});
	describe('review fixes (white-box: races and brute force)', () => {
		it('20 parallel pickup-code guesses: at most 5 are ever compared (no brute force)', async () => {
			const r = await rider(NEAR);
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			const real = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth)).body
				.delivery.pickupCode as string;
			const proof = await uploadPhoto(t, r.auth, 'PROOF');
			const guesses = Array.from({ length: 20 }, (_, i) =>
				String((Number(real) + 1 + i) % 10_000).padStart(4, '0'),
			);
			const res = await Promise.all(
				guesses.map((code) =>
					request(t.http)
						.post(`/v1/deliveries/${d.id}/pickup`)
						.set(r.auth)
						.send({ code, photoFileId: proof, ...SHOP_POINT }),
				),
			);
			expect(res.filter((x) => x.status === 422)).toHaveLength(5);
			expect(res.filter((x) => x.status === 429)).toHaveLength(15);
			expect((await delivery(o.id)).pickupCodeTries).toBe(5);
			// Locked now — even the right code is refused.
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/pickup`)
				.set(r.auth)
				.send({ code: real, photoFileId: proof, ...SHOP_POINT })
				.expect(429);
		});

		it('two "request rider" taps at once: one search, the other 409', async () => {
			await rider(NEAR);
			const o = await order();
			const both = await Promise.all([requestRider(o.id), requestRider(o.id)]);
			expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
			expect(await t.prisma.delivery.count({ where: { orderId: o.id } })).toBe(1);
		});

		it('a cancelled order cannot start a rider search', async () => {
			const o = await order(false);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/cancel`)
				.set(m.owner.auth)
				.send({ reasonCode: 'OTHER' })
				.expect(200);
			await requestRider(o.id).expect(409);
		});

		it('going offline cannot overwrite "on a job"', async () => {
			const r = await rider(NEAR);
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			await request(t.http)
				.post('/v1/rider/availability')
				.set(r.auth)
				.send({ online: false })
				.expect(409);
			expect(
				(await t.prisma.riderProfile.findUniqueOrThrow({ where: { id: r.riderId } })).availability,
			).toBe('ON_JOB');
		});

		it('a rider is never offered a delivery of their own order', async () => {
			// A pre-D-082 account that is buyer AND approved rider, standing next to the shop.
			const buyerAsRider = await rider(NEAR, {}, '03001110002', true);
			const o = await order();
			await requestRider(o.id).expect(200);
			expect(await offers(buyerAsRider)).toHaveLength(0);
		});
	});
	describe('routes without a success-path test before QA-M12', () => {
		it('the assigned rider marks arrival at the shop', async () => {
			const r = await rider();
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			await request(t.http)
				.post(`/v1/deliveries/${d.id}/arrived-pickup`)
				.set(r.auth)
				.send(SHOP_POINT)
				.expect(200);
			const after = await delivery(o.id);
			expect(after.status).toBe('AT_PICKUP');
			expect(after.arrivedPickupAt).not.toBeNull();
		});

		it('a rejected rider can start again only after the waiting time; non-riders cannot', async () => {
			const u = await loginAs(t, nextPhone(), 'RIDER');
			const profile = await t.prisma.riderProfile.create({
				data: {
					userId: u.userId,
					districtId: m.district.id,
					vehicleClass: 'BIKE',
					vehicleNumber: 'LEB-9',
				},
			});
			const rejected = await t.prisma.verificationRequest.create({
				data: {
					subjectType: 'RIDER',
					subjectId: profile.id,
					userId: u.userId,
					status: 'REJECTED',
					decidedAt: new Date(),
				},
			});
			const again = () => request(t.http).post('/v1/rider/onboarding/reapply').set(u.auth);
			expect((await again().expect(409)).body.error.code).toBe('REAPPLY_TOO_SOON');
			await t.prisma.verificationRequest.update({
				where: { id: rejected.id },
				data: { decidedAt: new Date(Date.now() - 31 * 86_400_000) },
			});
			await again().expect(200);
			const latest = await t.prisma.verificationRequest.findFirstOrThrow({
				where: { subjectId: profile.id },
				orderBy: { version: 'desc' },
			});
			expect(latest).toMatchObject({ status: 'DRAFT', version: 2 });
			await again().expect(409);
			await request(t.http).post('/v1/rider/onboarding/reapply').set(m.buyer.auth).expect(404);
		});
	});
	describe('abuse (QA-M35)', () => {
		it('pickup code: 20 parallel wrong guesses use exactly 5 tries; then even the right code is locked', async () => {
			const r = await rider();
			const o = await order();
			await requestRider(o.id).expect(200);
			const d = await delivery(o.id);
			await accept(r, d.id).expect(200);
			const photoFileId = await uploadPhoto(t, r.auth, 'PROOF');
			const right = (await request(t.http).get(`/v1/shop/orders/${o.id}`).set(m.owner.auth)).body
				.delivery.pickupCode as string;
			const wrong = right === '0000' ? '1111' : '0000';
			const guess = (code: string) =>
				request(t.http)
					.post(`/v1/deliveries/${d.id}/pickup`)
					.set(r.auth)
					.send({ code, photoFileId, ...SHOP_POINT });
			const res = await Promise.all(Array.from({ length: 20 }, () => guess(wrong)));
			const codes = res.map((x) => x.body.error?.code).sort();
			expect(codes.filter((c) => c === 'CODE_INVALID')).toHaveLength(5);
			expect(codes.filter((c) => c === 'CODE_LOCKED')).toHaveLength(15);
			expect((await delivery(o.id)).pickupCodeTries).toBe(5);
			expect((await guess(right)).body.error.code).toBe('CODE_LOCKED');
			expect((await delivery(o.id)).status).not.toBe('PICKED_UP');
		});

		it('accepting jobs is limited to 30 per minute per rider (stops accept-everything bots)', async () => {
			const r = await rider();
			const statuses: number[] = [];
			for (let i = 0; i < 31; i++) {
				const id = `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`;
				const res = await request(t.http)
					.post(`/v1/deliveries/${id}/accept`)
					.set(r.auth)
					.set('Idempotency-Key', `accept-bot-${String(i).padStart(10, '0')}`);
				statuses.push(res.status);
			}
			expect(statuses.slice(0, 30).every((s) => s !== 429)).toBe(true);
			expect(statuses[30]).toBe(429);
		});
	});
});
