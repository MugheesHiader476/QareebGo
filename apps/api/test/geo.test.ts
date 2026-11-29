import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENV } from '../src/config/config.module.js';
import type { Env } from '../src/config/env.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';

// Inside the test service area (74.2–74.5 E, 31.37–31.67 N) and outside it.
const INSIDE = { lat: 31.52, lng: 74.35 };
const INSIDE_2 = { lat: 31.45, lng: 74.3 };
const OUTSIDE = { lat: 33.7, lng: 73.05 }; // far away

describe('districts, service areas and saved addresses', () => {
	let t: TestApp;
	let me: Awaited<ReturnType<typeof loginAs>>;
	let other: Awaited<ReturnType<typeof loginAs>>;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		await createDistrict(t.prisma);
		me = await loginAs(t, '03000000001');
		other = await loginAs(t, '03000000002');
	});

	const save = (body: object, auth = me.auth) =>
		request(t.http).post('/v1/me/addresses').set(auth).send(body);

	it('lists live districts without logging in', async () => {
		await t.prisma.district.create({
			data: {
				slug: 'not-live',
				nameEn: 'Hidden',
				nameUr: 'x',
				province: 'Sindh',
				centerLat: 25,
				centerLng: 68,
			},
		});
		const res = await request(t.http).get('/v1/districts').expect(200);
		expect(res.body.items.map((d: { slug: string }) => d.slug)).toEqual(['test-district']);
	});

	it('resolves a GPS point to its district and service area', async () => {
		const inside = await request(t.http).get('/v1/geo/resolve').query(INSIDE).expect(200);
		expect(inside.body).toMatchObject({
			inServiceArea: true,
			district: { nameEn: 'Test District' },
			serviceArea: { name: 'Main town' },
		});
		const outside = await request(t.http).get('/v1/geo/resolve').query(OUTSIDE).expect(200);
		expect(outside.body).toEqual({ inServiceArea: false, district: null, serviceArea: null });
		await request(t.http).get('/v1/geo/resolve').query({ lat: 200, lng: 0 }).expect(400);
	});

	it('saves an address; the district comes from the GPS point; the first one is default', async () => {
		const res = await save({
			landmarkText: 'Near Jamia Masjid, Ward 5',
			...INSIDE,
			contactPhone: '0301 2345678',
		}).expect(201);
		expect(res.body).toMatchObject({
			label: 'HOME',
			isDefault: true,
			districtNameEn: 'Test District',
			contactPhone: '+923012345678',
		});
		const meRes = await request(t.http).get('/v1/me').set(me.auth).expect(200);
		expect(meRes.body.defaultAddressId).toBe(res.body.id);
	});

	it('DEV_ANY_LOCATION (development only) treats any point as inside the launch area', async () => {
		const env = t.app.get<Env>(ENV);
		env.DEV_ANY_LOCATION = true;
		try {
			const far = await request(t.http).get('/v1/geo/resolve').query(OUTSIDE).expect(200);
			expect(far.body).toMatchObject({
				inServiceArea: true,
				district: { nameEn: 'Test District' },
			});
			await save({ landmarkText: 'My test house', ...OUTSIDE }).expect(201);
		} finally {
			env.DEV_ANY_LOCATION = false;
		}
	});

	it('refuses addresses outside the service area and missing landmarks', async () => {
		const outside = await save({ landmarkText: 'Somewhere far', ...OUTSIDE }).expect(422);
		expect(outside.body.error.code).toBe('OUTSIDE_SERVICE_AREA');
		const noLandmark = await save({ landmarkText: 'x', ...INSIDE }).expect(400);
		expect(noLandmark.body.error.details[0].message).toMatch(/landmark/);
		await save({ landmarkText: 'Near school', ...INSIDE, districtId: 'forged' }).expect(400); // client cannot pick the district
	});

	it('only one default; changing default and deleting the default move it correctly', async () => {
		const a = await save({ landmarkText: 'Home near mosque', ...INSIDE }).expect(201);
		const b = await save({
			label: 'SHOP',
			landmarkText: 'Main bazaar shop',
			...INSIDE_2,
			isDefault: true,
		}).expect(201);
		let list = await request(t.http).get('/v1/me/addresses').set(me.auth).expect(200);
		expect(
			list.body.items.map((x: { id: string; isDefault: boolean }) => [x.id, x.isDefault]),
		).toEqual([
			[b.body.id, true],
			[a.body.id, false],
		]);

		await request(t.http)
			.patch(`/v1/me/addresses/${a.body.id}`)
			.set(me.auth)
			.send({ isDefault: true })
			.expect(200);
		await request(t.http).delete(`/v1/me/addresses/${a.body.id}`).set(me.auth).expect(204);
		list = await request(t.http).get('/v1/me/addresses').set(me.auth).expect(200);
		expect(list.body.items).toEqual([expect.objectContaining({ id: b.body.id, isDefault: true })]);
	});

	it('edits move the district with the pin and validate lat/lng together', async () => {
		const a = await save({ landmarkText: 'Home near mosque', ...INSIDE }).expect(201);
		await request(t.http)
			.patch(`/v1/me/addresses/${a.body.id}`)
			.set(me.auth)
			.send({ lat: 31.5 })
			.expect(400);
		const moved = await request(t.http)
			.patch(`/v1/me/addresses/${a.body.id}`)
			.set(me.auth)
			.send({ ...INSIDE_2, landmarkText: 'New house' })
			.expect(200);
		expect(moved.body).toMatchObject({ lat: INSIDE_2.lat, landmarkText: 'New house' });
		await request(t.http)
			.patch(`/v1/me/addresses/${a.body.id}`)
			.set(me.auth)
			.send({ ...OUTSIDE })
			.expect(422);
	});

	it('at most 10 addresses', async () => {
		for (let i = 0; i < 10; i += 1)
			await save({ landmarkText: `Landmark number ${i}`, ...INSIDE }).expect(201);
		const res = await save({ landmarkText: 'One too many', ...INSIDE }).expect(422);
		expect(res.body.error.code).toBe('ADDRESS_LIMIT');
	});

	it('private answers are never cached: no ETag, no empty 304, Cache-Control no-store', async () => {
		await save({ landmarkText: 'Near school', ...INSIDE }).expect(201);
		const res = await request(t.http)
			.get('/v1/me/addresses')
			.set(me.auth)
			.set('If-None-Match', 'W/"anything"')
			.expect(200);
		expect(res.headers.etag).toBeUndefined();
		expect(res.headers['cache-control']).toBe('no-store');
		expect(res.body.items ?? res.body).toBeTruthy();
	});

	it("another user's address is 404 for edit and delete, and never in their list", async () => {
		const mine = await save({ landmarkText: 'Home near mosque', ...INSIDE }).expect(201);
		await expectNotYours(t, 'patch', `/v1/me/addresses/${mine.body.id}`, other.accessToken, {
			landmarkText: 'Hijacked',
		});
		await expectNotYours(t, 'delete', `/v1/me/addresses/${mine.body.id}`, other.accessToken);
		const theirs = await request(t.http).get('/v1/me/addresses').set(other.auth).expect(200);
		expect(theirs.body.items).toEqual([]);
		const still = await request(t.http).get('/v1/me/addresses').set(me.auth).expect(200);
		expect(still.body.items[0].landmarkText).toBe('Home near mosque');
	});

	it('addresses need a login', async () => {
		await request(t.http).get('/v1/me/addresses').expect(401);
	});
});
