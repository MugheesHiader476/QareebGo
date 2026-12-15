/** Buyer browsing & search (task 3.1). */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createShop } from './helpers/catalog.js';
import { loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';
import { BUYER_POINT, setupMarket } from './helpers/market.js';

describe('browse & search', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	const at = `lat=${BUYER_POINT.lat}&lng=${BUYER_POINT.lng}`;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		m = await setupMarket(t);
	});

	/** A second shop owned by someone else, at `lat`. */
	async function otherShop(
		lat: number,
		data: { isOpen?: boolean; status?: 'ACTIVE' | 'SUSPENDED'; phone?: string } = {},
	) {
		const owner = await loginAs(t, data.phone ?? '03001110005');
		const shop = await createShop(t.prisma, owner.userId, m.district.id, data.status ?? 'ACTIVE');
		await t.prisma.shop.update({
			where: { id: shop.id },
			data: { lat, lng: 74.35, isOpen: data.isOpen ?? true, name: 'Second Store' },
		});
		return shop;
	}

	it('home: nearby shops (open first) and popular in-stock products; no login needed', async () => {
		await m.product('sugar', { name: 'Cheeni 1kg' });
		const closed = await otherShop(31.525, { isOpen: false });
		await m.product('tea', { name: 'Tapal 190g', shopId: closed.id });
		const res = await request(t.http).get(`/v1/home?${at}`).expect(200);
		expect(res.body.district).toMatchObject({ nameEn: 'Test District' });
		expect(res.body.shops.map((s: { id: string }) => s.id)).toEqual([m.shop.id, closed.id]);
		expect(res.body.shops[1]).toMatchObject({ isOpenNow: false });
		expect(res.body.popular.map((p: { name: string }) => p.name)).toEqual(['Cheeni 1kg']); // closed shop's items hidden
		expect(res.body.popular[0].shop.distanceM).toBeGreaterThan(1000);
	});

	it('shops out of delivery range or suspended are not listed', async () => {
		await otherShop(31.65); // ~13 km away, range 10 km
		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { status: 'SUSPENDED', suspensionSource: 'STAFF' },
		});
		const res = await request(t.http).get(`/v1/shops?${at}`).expect(200);
		expect(res.body.items).toEqual([]);
	});

	it('products by department include everything under it; a shop page lists even when closed', async () => {
		await m.product('cooking-oil', { name: 'Dalda 1L' });
		await m.product('ghee', { name: 'Dalda Ghee' });
		await m.product('shampoo', { name: 'Sunsilk' });
		const grocery = m.ids.get('grocery') as string;
		const res = await request(t.http).get(`/v1/products?${at}&categoryId=${grocery}`).expect(200);
		expect(res.body.items.map((p: { name: string }) => p.name).sort()).toEqual([
			'Dalda 1L',
			'Dalda Ghee',
		]);

		await t.prisma.shop.update({ where: { id: m.shop.id }, data: { isOpen: false } });
		expect((await request(t.http).get(`/v1/products?${at}`).expect(200)).body.items).toEqual([]);
		const page = await request(t.http).get(`/v1/products?${at}&shopId=${m.shop.id}`).expect(200);
		expect(page.body.items).toHaveLength(3);
		const shop = await request(t.http).get(`/v1/shops/${m.shop.id}?${at}`).expect(200);
		expect(shop.body).toMatchObject({ isOpenNow: false, deliversHere: true });
		expect(shop.body.categories).toHaveLength(3);
	});

	it('search understands Urdu / Roman spellings through the category words, and typos in names', async () => {
		await m.product('sugar', { name: 'Al-Noor Sugar 1kg' });
		await m.product('tea', { name: 'Tapal Danedar 950g' });
		const cheeni = await request(t.http).get(`/v1/search/suggest?${at}&q=cheeni`).expect(200);
		expect(cheeni.body.products.map((p: { name: string }) => p.name)).toEqual([
			'Al-Noor Sugar 1kg',
		]);
		expect(cheeni.body.categories[0].nameEn).toBe('Sugar & gur');
		const typo = await request(t.http).get(`/v1/products?${at}&q=tapaal danedar`).expect(200);
		expect(typo.body.items[0].name).toBe('Tapal Danedar 950g');
	});

	it('sorting and paging', async () => {
		for (const [i, price] of [30_000n, 10_000n, 20_000n].entries()) {
			await m.product('rice', { name: `Rice ${i}`, pricePaisa: price });
		}
		const cheap = await request(t.http)
			.get(`/v1/products?${at}&sort=price_asc&limit=2`)
			.expect(200);
		expect(cheap.body.items.map((p: { pricePaisa: number }) => p.pricePaisa)).toEqual([
			10_000, 20_000,
		]);
		const next = await request(t.http)
			.get(`/v1/products?${at}&sort=price_asc&limit=2&cursor=${cheap.body.nextCursor}`)
			.expect(200);
		expect(next.body.items.map((p: { pricePaisa: number }) => p.pricePaisa)).toEqual([30_000]);
		expect(next.body.nextCursor).toBeNull();
	});

	it('filters: in stock only and a price range (D-104)', async () => {
		await m.product('rice', { name: 'Rice cheap', pricePaisa: 8_000n });
		await m.product('rice', { name: 'Rice mid', pricePaisa: 30_000n });
		await m.product('rice', { name: 'Rice sold out', pricePaisa: 30_000n, inStock: false });
		await m.product('rice', { name: 'Rice dear', pricePaisa: 250_000n });
		const names = async (query: string) =>
			(
				await request(t.http).get(`/v1/products?${at}&sort=price_asc&${query}`).expect(200)
			).body.items.map((p: { name: string }) => p.name);

		expect(await names('inStock=true')).toEqual(['Rice cheap', 'Rice mid', 'Rice dear']);
		expect(await names('minPricePaisa=10000&maxPricePaisa=50000')).toEqual([
			'Rice mid',
			'Rice sold out',
		]);
		expect(await names('inStock=true&minPricePaisa=10000&maxPricePaisa=50000')).toEqual([
			'Rice mid',
		]);
		expect(await names('minPricePaisa=200000')).toEqual(['Rice dear']);
		// Save data (D-107): every card also offers the small photo (none here: no photos uploaded).
		const one = await request(t.http).get(`/v1/products?${at}&limit=1`).expect(200);
		expect(one.body.items[0]).toHaveProperty('thumbSmallUrl', null);
		await request(t.http)
			.get(`/v1/products?${at}&minPricePaisa=50000&maxPricePaisa=10000`)
			.expect(400);
		await request(t.http).get(`/v1/products?${at}&inStock=yes`).expect(400);
	});

	it('better-rated shops come first in shop lists and search; every shop is still listed (D-099)', async () => {
		const great = await otherShop(31.525);
		const fresh = await otherShop(31.52, { phone: '03001110006' });
		const closedBest = await otherShop(31.522, { phone: '03001110007', isOpen: false });
		await t.prisma.shop.update({
			where: { id: great.id },
			data: { ratingAvg: 4.8, ratingCount: 50 },
		});
		await t.prisma.shop.update({
			where: { id: m.shop.id },
			data: { ratingAvg: 3, ratingCount: 20 },
		});
		await t.prisma.shop.update({
			where: { id: closedBest.id },
			data: { ratingAvg: 5, ratingCount: 300 },
		});
		for (const shopId of [m.shop.id, great.id, fresh.id, closedBest.id])
			await m.product('sugar', { name: 'Cheeni 1kg', shopId, pricePaisa: 15_000n });
		const order = [great.id, fresh.id, m.shop.id];

		// Shop list: open first, then by rating (a new shop sits between good and poor ones).
		const shops = await request(t.http).get(`/v1/shops?${at}`).expect(200);
		expect(shops.body.items.map((s: { id: string }) => s.id)).toEqual([...order, closedBest.id]);
		const home = await request(t.http).get(`/v1/home?${at}`).expect(200);
		expect(home.body.shops.map((s: { id: string }) => s.id)).toEqual([...order, closedBest.id]);

		const shopOrder = (items: { shop: { id: string } }[]) => items.map((p) => p.shop.id);
		// The same product from several shops: better-rated shop first, for search and lists.
		const search = await request(t.http).get(`/v1/products?${at}&q=cheeni`).expect(200);
		expect(shopOrder(search.body.items)).toEqual(order);
		expect(search.body.items[0].shop).toMatchObject({ ratingAvg: 4.8, ratingCount: 50 });
		const popular = await request(t.http).get(`/v1/products?${at}&sort=popular`).expect(200);
		expect(shopOrder(popular.body.items)).toEqual(order);
		// Same price: the rating breaks the tie.
		const cheap = await request(t.http).get(`/v1/products?${at}&sort=price_asc`).expect(200);
		expect(shopOrder(cheap.body.items)).toEqual(order);
	});

	it('product detail; hidden, switched-off-category and unknown products are 404', async () => {
		const oil = await m.product('cooking-oil', { name: 'Dalda 1L' });
		await m.product('cooking-oil', { name: 'Habib 1L' });
		const res = await request(t.http).get(`/v1/products/${oil.id}?${at}`).expect(200);
		expect(res.body).toMatchObject({ name: 'Dalda 1L', categoryNameEn: 'Cooking oil' });
		expect(res.body.similar.map((p: { name: string }) => p.name)).toEqual(['Habib 1L']);
		await t.prisma.product.update({ where: { id: oil.id }, data: { status: 'HIDDEN' } });
		await request(t.http).get(`/v1/products/${oil.id}?${at}`).expect(404);
		await request(t.http)
			.get(`/v1/products/00000000-0000-7000-8000-000000000001?${at}`)
			.expect(404);
		const habib = await t.prisma.product.findFirstOrThrow({ where: { name: 'Habib 1L' } });
		await t.prisma.category.update({ where: { id: habib.categoryId }, data: { isActive: false } });
		t.app.get(CategoryIndexService).invalidate();
		await request(t.http).get(`/v1/products/${habib.id}?${at}`).expect(404);
	});

	it('needs a location', async () => {
		await request(t.http).get('/v1/home').expect(400);
	});
	describe('abuse (QA-M35)', () => {
		it('text search is limited to 120 per minute per internet address; other addresses are not affected', async () => {
			const ask = (ip: string) =>
				request(t.http).get(`/v1/search/suggest?q=oil&${at}`).set('X-Forwarded-For', ip);
			const statuses: number[] = [];
			for (let i = 0; i < 121; i++) statuses.push((await ask('10.9.9.9')).status);
			expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
			expect(statuses[120]).toBe(429);
			await ask('10.9.9.10').expect(200);
		});
	});
});
