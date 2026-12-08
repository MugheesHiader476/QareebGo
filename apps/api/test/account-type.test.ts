/**
 * One phone number = one account type (D-082): buyer, shop owner or rider — never two.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs, nextTestIp, TEST_PASSWORD } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { BUYER_POINT, setupMarket } from './helpers/market.js';

describe('one number = one account type', () => {
	let t: TestApp;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
	});

	it('a new number becomes exactly the chosen type', async () => {
		const shop = await loginAs(t, '03002220031', 'SHOP_OWNER');
		const me = await request(t.http).get('/v1/me').set(shop.auth).expect(200);
		expect(me.body).toMatchObject({
			accountType: 'SHOP_OWNER',
			roles: ['SHOP_OWNER'],
			capabilities: ['shop:onboarding'],
		});
		const rider = await loginAs(t, '03002220032', 'RIDER');
		const rme = await request(t.http).get('/v1/me').set(rider.auth).expect(200);
		expect(rme.body).toMatchObject({ accountType: 'RIDER', capabilities: ['rider:onboarding'] });
		const buyer = await loginAs(t, '03002220033', 'BUYER');
		const bme = await request(t.http).get('/v1/me').set(buyer.auth).expect(200);
		expect(bme.body).toMatchObject({ accountType: 'BUYER', capabilities: ['buyer'] });
	});

	it('the wrong type is refused only after the right password, with no login', async () => {
		await loginAs(t, '03002220034', 'SHOP_OWNER');
		const login = (password: string, accountType: string) =>
			request(t.http)
				.post('/v1/auth/login')
				.set('X-Forwarded-For', nextTestIp())
				.send({ phone: '03002220034', password, accountType });
		// Wrong password: the type is never revealed.
		const guess = await login('wrong-pass-1', 'BUYER').expect(401);
		expect(guess.body.error.code).toBe('INVALID_CREDENTIALS');
		expect(guess.body.error.details?.registeredAs).toBeUndefined();
		const wrong = await login(TEST_PASSWORD, 'BUYER').expect(409);
		expect(wrong.body.error).toMatchObject({
			code: 'ACCOUNT_TYPE_MISMATCH',
			details: { registeredAs: 'SHOP_OWNER' },
		});
		expect(wrong.body.tokens).toBeUndefined();
		const right = await login(TEST_PASSWORD, 'SHOP_OWNER').expect(200);
		expect(right.body.user.accountType).toBe('SHOP_OWNER');
		// Signing the same number up again as another type is refused.
		const again = await request(t.http)
			.post('/v1/auth/register')
			.set('X-Forwarded-For', nextTestIp())
			.send({ phone: '03002220034', password: TEST_PASSWORD, accountType: 'RIDER' })
			.expect(409);
		expect(again.body.error.code).toBe('PHONE_TAKEN');
	});

	it('a buyer cannot open a shop or apply as a rider', async () => {
		const buyer = await loginAs(t, '03002220035', 'BUYER');
		const shop = await request(t.http)
			.post('/v1/shop/onboarding')
			.set(buyer.auth)
			.send({
				name: 'Ali Kiryana Store',
				shopType: 'GROCERY',
				landmarkText: 'Near Jamia Masjid, Ward 5',
				...BUYER_POINT,
			});
		expect(shop.status).toBe(409);
		expect(shop.body.error.code).toBe('ACCOUNT_TYPE_MISMATCH');
		const rider = await request(t.http)
			.post('/v1/rider/onboarding')
			.set(buyer.auth)
			.send({ vehicleClass: 'BIKE', ...BUYER_POINT });
		expect(rider.status).toBe(409);
		expect(rider.body.error.details).toEqual({ registeredAs: 'BUYER' });
	});

	it('shop owners and riders cannot order or save delivery addresses', async () => {
		const m = await setupMarket(t);
		const oil = await m.product('cooking-oil');
		const rider = await loginAs(t, '03002220036', 'RIDER');
		for (const who of [m.owner, rider]) {
			const quote = await request(t.http)
				.post('/v1/checkout/quote')
				.set(who.auth)
				.send({
					shopId: m.shop.id,
					items: [{ productId: oil.id, quantity: 1 }],
					addressId: m.addressId,
				});
			expect(quote.status).toBe(409);
			expect(quote.body.error.code).toBe('ACCOUNT_TYPE_MISMATCH');
			await request(t.http)
				.post('/v1/me/addresses')
				.set(who.auth)
				.send({ landmarkText: 'Near the mosque', ...BUYER_POINT })
				.expect(409);
		}
	});
});
