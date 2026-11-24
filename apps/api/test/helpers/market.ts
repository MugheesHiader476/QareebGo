/** A small working market for browse/order tests: categories, 5 % commission, an open shop, a buyer. */
import request from 'supertest';
import type { TestApp } from './app.js';
import { createShop, seedCategories } from './catalog.js';
import { loginAs } from './cross-tenant.js';
import { createDistrict } from './db.js';

export const SHOP_POINT = { lat: 31.52, lng: 74.35 };
/** ~1.1 km north of the shop, inside the test district's service area. */
export const BUYER_POINT = { lat: 31.53, lng: 74.35 };

export async function setupMarket(
	t: TestApp,
	phones = { owner: '03001110001', buyer: '03001110002' },
) {
	const ids = await seedCategories(t.prisma);
	const district = await createDistrict(t.prisma);
	await t.prisma.commissionRule.create({ data: { scope: 'GLOBAL', rateBps: 500 } });
	const owner = await loginAs(t, phones.owner, 'SHOP_OWNER');
	const shop = await createShop(t.prisma, owner.userId, district.id);
	await t.prisma.shop.update({
		where: { id: shop.id },
		data: { isOpen: true, lat: SHOP_POINT.lat, lng: SHOP_POINT.lng, phonePublic: '+923001110001' },
	});
	const buyer = await loginAs(t, phones.buyer);
	const address = await request(t.http)
		.post('/v1/me/addresses')
		.set(buyer.auth)
		.send({
			landmarkText: 'Near Jamia Masjid',
			areaName: 'Ward 5',
			...BUYER_POINT,
			isDefault: true,
		})
		.expect(201);
	const product = (
		slug: string,
		data: Partial<{
			name: string;
			pricePaisa: bigint;
			stockMode: 'TOGGLE' | 'TRACKED';
			stockQty: number | null;
			inStock: boolean;
			shopId: string;
		}> = {},
	) =>
		t.prisma.product.create({
			data: {
				shopId: data.shopId ?? shop.id,
				districtId: district.id,
				categoryId: ids.get(slug) as string,
				name: data.name ?? `Item ${slug}`,
				pricePaisa: data.pricePaisa ?? 50_000n,
				stockMode: data.stockMode ?? 'TOGGLE',
				stockQty: data.stockQty ?? null,
				inStock: data.inStock ?? true,
				status: 'ACTIVE',
			},
		});
	return { ids, district, owner, shop, buyer, addressId: address.body.id as string, product };
}
