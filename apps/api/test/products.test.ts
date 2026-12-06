/**
 * Shop products (task 2.7) and staff moderation (task 2.9 API).
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createShop, seedCategories } from './helpers/catalog.js';
import { expectNotYours, loginAs } from './helpers/cross-tenant.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { uploadPhoto } from './helpers/files.js';

describe('shop products', () => {
	let t: TestApp;
	let ids: Map<string, string>;
	let districtId: string;
	let owner: Awaited<ReturnType<typeof loginAs>>;
	let other: Awaited<ReturnType<typeof loginAs>>;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		ids = await seedCategories(t.prisma);
		districtId = (await createDistrict(t.prisma)).id;
		owner = await loginAs(t, '03001110001');
		other = await loginAs(t, '03001110002');
		await createShop(t.prisma, owner.userId, districtId);
		await createShop(t.prisma, other.userId, districtId);
	});

	const id = (slug: string) => ids.get(slug) as string;
	const add = (body: object, auth = owner.auth) =>
		request(t.http)
			.post('/v1/shop/products')
			.set(auth)
			.send({
				name: 'Dalda Cooking Oil 1L',
				categoryId: id('cooking-oil'),
				pricePaisa: 60_000,
				...body,
			});

	it('an approved shop adds a product in a few fields; it is live at once', async () => {
		const photo = await uploadPhoto(t, owner.auth, 'PRODUCT_IMAGE');
		const res = await add({ imageFileIds: [photo], unitLabel: '1 litre' }).expect(201);
		expect(res.body).toMatchObject({
			name: 'Dalda Cooking Oil 1L',
			pricePaisa: 60_000,
			status: 'ACTIVE',
			inStock: true,
			stockMode: 'TOGGLE',
			sizeClass: 'M',
			categoryPath: 'grocery.oil-ghee.cooking-oil',
			flagged: false,
		});
		expect(res.body.images[0]).toMatchObject({ fileId: photo, status: 'READY' });
		expect(res.body.images[0].thumbUrl).toMatch(/thumb\.webp$/);
		const list = await request(t.http).get('/v1/shop/products').set(owner.auth).expect(200);
		expect(list.body.items).toHaveLength(1);
	});

	it('only approved shops can list products', async () => {
		const pending = await loginAs(t, '03001110003');
		await createShop(t.prisma, pending.userId, districtId, 'PENDING_VERIFICATION');
		expect((await add({}, pending.auth).expect(403)).body.error.code).toBe('SHOP_NOT_ACTIVE');
		const none = await loginAs(t, '03001110004');
		await add({}, none.auth).expect(404);
		await request(t.http).get('/v1/shop/products').set(none.auth).expect(404);
	});

	it('restricted categories wait for staff review; prohibited items are blocked', async () => {
		const med = await add({
			name: 'Panadol 500mg strip',
			categoryId: id('otc-medicines'),
			pricePaisa: 5_000,
		}).expect(201);
		expect(med.body.status).toBe('PENDING_REVIEW');
		for (const name of ['LPG gas cylinder 11kg', 'Fresh mutton 1kg', '30 bore pistol']) {
			const res = await add({ name }).expect(422);
			expect(res.body.error.code, name).toBe('PROHIBITED_ITEM');
		}
		await add({ name: 'Dalda', description: 'with free gas cylinder' }).expect(422);
		await add({ categoryId: id('oil-ghee') }).expect(422); // not a leaf
	});

	it('validates price, "was" price and tracked stock', async () => {
		await add({ pricePaisa: 50 }).expect(400);
		await add({ pricePaisa: 1050.5 }).expect(400);
		await add({ compareAtPaisa: 50_000 }).expect(400);
		await add({ stockMode: 'TRACKED' }).expect(400);
		const tracked = await add({ stockMode: 'TRACKED', stockQty: 0 }).expect(201);
		expect(tracked.body.inStock).toBe(false);
		const restocked = await request(t.http)
			.patch(`/v1/shop/products/${tracked.body.id}`)
			.set(owner.auth)
			.send({ stockQty: 12 })
			.expect(200);
		expect(restocked.body).toMatchObject({ stockQty: 12, inStock: true });
	});

	it('edit price, hide/show, quick stock switches and archive', async () => {
		const p = await add({}).expect(201);
		const edited = await request(t.http)
			.patch(`/v1/shop/products/${p.body.id}`)
			.set(owner.auth)
			.send({ pricePaisa: 62_000 })
			.expect(200);
		expect(edited.body.pricePaisa).toBe(62_000);
		expect(
			(
				await request(t.http)
					.patch(`/v1/shop/products/${p.body.id}`)
					.set(owner.auth)
					.send({ hidden: true })
					.expect(200)
			).body.status,
		).toBe('HIDDEN');
		expect(
			(
				await request(t.http)
					.patch(`/v1/shop/products/${p.body.id}`)
					.set(owner.auth)
					.send({ hidden: false })
					.expect(200)
			).body.status,
		).toBe('ACTIVE');
		const theirs = await add({}, other.auth).expect(201);
		const bulk = await request(t.http)
			.post('/v1/shop/products/bulk-stock')
			.set(owner.auth)
			.send({
				items: [
					{ id: p.body.id, inStock: false },
					{ id: theirs.body.id, inStock: false },
				],
			})
			.expect(200);
		expect(bulk.body.updated).toBe(1); // someone else's product is silently skipped
		expect(
			(await t.prisma.product.findUniqueOrThrow({ where: { id: theirs.body.id } })).inStock,
		).toBe(true);
		await request(t.http).delete(`/v1/shop/products/${p.body.id}`).set(owner.auth).expect(204);
		expect(
			(await request(t.http).get('/v1/shop/products').set(owner.auth).expect(200)).body.items,
		).toEqual([]);
		await request(t.http).get(`/v1/shop/products/${p.body.id}`).set(owner.auth).expect(404);
	});

	it('editing a live product cannot dodge moderation (QA-M35)', async () => {
		const p = await add({}).expect(201);
		expect(p.body.status).toBe('ACTIVE');
		const patch = (body: object) =>
			request(t.http).patch(`/v1/shop/products/${p.body.id}`).set(owner.auth).send(body);
		expect((await patch({ name: 'LPG gas cylinder 11kg' }).expect(422)).body.error.code).toBe(
			'PROHIBITED_ITEM',
		);
		await patch({ description: 'with free gas cylinder' }).expect(422);
		await patch({ status: 'ACTIVE' }).expect(400); // not a field: cannot approve itself
		const still = await t.prisma.product.findUniqueOrThrow({ where: { id: p.body.id } });
		expect(still).toMatchObject({ name: 'Dalda Cooking Oil 1L', status: 'ACTIVE' });
		// Moving into a restricted category sends it back to staff review (not live).
		const moved = await patch({
			categoryId: id('otc-medicines'),
			name: 'Panadol 500mg strip',
		}).expect(200);
		expect(moved.body.status).toBe('PENDING_REVIEW');
	});

	it("another shop's product is 404 for every action (cross-tenant)", async () => {
		const p = await add({}).expect(201);
		const path = `/v1/shop/products/${p.body.id}`;
		await expectNotYours(t, 'get', path, other.accessToken);
		await expectNotYours(t, 'patch', path, other.accessToken, { pricePaisa: 1_000 });
		await expectNotYours(t, 'delete', path, other.accessToken);
		const theirPhoto = await uploadPhoto(t, other.auth, 'PRODUCT_IMAGE');
		const res = await add({ imageFileIds: [theirPhoto] }).expect(404);
		expect(res.body.error.code).toBe('FILE_NOT_FOUND');
	});

	it('starting from a master item fills details; unusual prices are flagged but stay listed', async () => {
		const master = await t.prisma.masterProduct.create({
			data: {
				categoryId: id('cooking-oil'),
				nameEn: 'Dalda Cooking Oil 1L',
				unitLabel: '1 litre',
				sizeClass: 'M',
			},
		});
		for (const price of [60_000, 61_000, 59_000]) {
			const shopUser = await loginAs(t, `0300111000${5 + [60_000, 61_000, 59_000].indexOf(price)}`);
			await createShop(t.prisma, shopUser.userId, districtId);
			await add({ masterProductId: master.id, pricePaisa: price }, shopUser.auth).expect(201);
		}
		const fair = await add({ masterProductId: master.id, pricePaisa: 62_000 }).expect(201);
		expect(fair.body).toMatchObject({
			unitLabel: '1 litre',
			masterProductId: master.id,
			flagged: false,
		});
		const odd = await add({ masterProductId: master.id, pricePaisa: 600_000 }, other.auth).expect(
			201,
		);
		expect(odd.body).toMatchObject({ status: 'ACTIVE', flagged: true });
		const fixed = await request(t.http)
			.patch(`/v1/shop/products/${odd.body.id}`)
			.set(other.auth)
			.send({ pricePaisa: 61_500 })
			.expect(200);
		expect(fixed.body.flagged).toBe(false);
	});

	it('learning loop: the final category choice is recorded with the suggestion', async () => {
		const suggestion = await request(t.http)
			.post('/v1/catalog/suggest-category')
			.set(owner.auth)
			.send({ text: 'Dalda cooking oil' })
			.expect(200);
		const p = await add({ suggestionId: suggestion.body.suggestionId }).expect(201);
		const log = await t.prisma.categorySuggestionLog.findUniqueOrThrow({
			where: { id: suggestion.body.suggestionId },
		});
		expect(log).toMatchObject({ chosenId: id('cooking-oil'), productId: p.body.id });
		expect(
			(await t.prisma.product.findUniqueOrThrow({ where: { id: p.body.id } })).categorySource,
		).toBe('SUGGESTED');
		// Another shop cannot attach itself to my suggestion.
		await add({ suggestionId: suggestion.body.suggestionId }, other.auth).expect(201);
		expect(
			(
				await t.prisma.categorySuggestionLog.findUniqueOrThrow({
					where: { id: suggestion.body.suggestionId },
				})
			).productId,
		).toBe(p.body.id);
	});

	describe('staff moderation', () => {
		it('pending items: approve or reject with a note; rejected items return to review when fixed', async () => {
			const { auth } = await loginAdmin(t, 'catalog@qareebgo.test', 'CATALOG');
			const med = await add({
				name: 'Panadol 500mg',
				categoryId: id('otc-medicines'),
				pricePaisa: 5_000,
			}).expect(201);
			const queue = await request(t.http)
				.get('/v1/admin/products/review-queue')
				.set(auth)
				.expect(200);
			expect(queue.body.items.map((i: { id: string }) => i.id)).toEqual([med.body.id]);
			expect(queue.body.items[0].shopName).toBe('Test Kiryana Store');

			await request(t.http)
				.post(`/v1/admin/products/${med.body.id}/reject`)
				.set(auth)
				.send({ note: 'Needs pharmacy licence' })
				.expect(200);
			const mine = await request(t.http)
				.get(`/v1/shop/products/${med.body.id}`)
				.set(owner.auth)
				.expect(200);
			expect(mine.body).toMatchObject({
				status: 'REJECTED',
				moderationNote: 'Needs pharmacy licence',
			});
			const fixed = await request(t.http)
				.patch(`/v1/shop/products/${med.body.id}`)
				.set(owner.auth)
				.send({ description: 'Licence no. 123' })
				.expect(200);
			expect(fixed.body.status).toBe('PENDING_REVIEW');
			const ok = await request(t.http)
				.post(`/v1/admin/products/${med.body.id}/approve`)
				.set(auth)
				.expect(200);
			expect(ok.body.status).toBe('ACTIVE');
			const actions = (await t.prisma.auditLog.findMany()).map((a) => a.action);
			expect(actions).toEqual(expect.arrayContaining(['product.reject', 'product.approve']));
		});

		it('recategorise moves the product and offers its name as a search word', async () => {
			const { auth } = await loginAdmin(t, 'catalog@qareebgo.test', 'CATALOG');
			const p = await add({ name: 'Sufi Banaspati 1kg' }).expect(201);
			const moved = await request(t.http)
				.post(`/v1/admin/products/${p.body.id}/recategorise`)
				.set(auth)
				.send({ categoryId: id('ghee') })
				.expect(200);
			expect(moved.body.categoryPath).toBe('grocery.oil-ghee.ghee');
			const candidates = await request(t.http)
				.get('/v1/admin/keyword-candidates')
				.set(auth)
				.expect(200);
			expect(candidates.body.items[0]).toMatchObject({
				term: 'sufi banaspati',
				source: 'RECATEGORISE',
			});
		});

		it('needs the catalog permission', async () => {
			const support = await loginAdmin(t, 'support@qareebgo.test', 'SUPPORT');
			await request(t.http).get('/v1/admin/products/review-queue').set(support.auth).expect(403);
			await request(t.http).get('/v1/admin/products/review-queue').set(owner.auth).expect(401);
		});
	});
});
