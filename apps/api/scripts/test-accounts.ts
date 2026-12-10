/**
 * DEVELOPMENT ONLY: creates (or refreshes) three ready test accounts at one place so the owner can
 * try every part of the app on his phone without the sign-up/verification steps:
 *   Buyer       0300 0000001  — with a saved delivery address
 *   Shop owner  0300 0000002  — shop ACTIVE and open, delivers 20 km, 8 products in stock
 *   Rider       0300 0000003  — rider ACTIVE (bike), ready to go online
 *   pnpm --filter @qareebgo/api accounts:test -- --lat 33.68 --lng 73.04
 * Log in with phone + password (D-089). The password is TEST_ACCOUNTS_PASSWORD from apps/api/.env, or
 * --password, or the dev default below — these are local development accounts only.
 * Pair with DEV_ANY_LOCATION=true so any place counts as inside the launch area.
 * Refuses to run in production or against a database that is not on this computer (dev-only.ts).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { assertLocalDevDatabase } from './dev-only.js';

const DATABASE_URL = assertLocalDevDatabase();

const argv = process.argv.slice(2).filter((a) => a !== '--');
const arg = (name: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 ? argv[i + 1] : undefined;
};

const PHONES = { buyer: '+923000000001', shop: '+923000000002', rider: '+923000000003' } as const;

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: DATABASE_URL }),
});

/** One number = one account type (D-082): the account gets exactly this one role. */
const PASSWORD = arg('password') ?? process.env.TEST_ACCOUNTS_PASSWORD ?? 'test-pass-2026';
const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });

async function user(phoneE164: string, fullName: string, role: 'BUYER' | 'SHOP_OWNER' | 'RIDER') {
	const login = { passwordHash, passwordSetAt: new Date() };
	const u = await prisma.user.upsert({
		where: { phoneE164 },
		create: { phoneE164, fullName, ...login },
		update: { fullName, status: 'ACTIVE', ...login },
	});
	await prisma.userRole.deleteMany({ where: { userId: u.id, role: { not: role } } });
	await prisma.userRole.upsert({
		where: { userId_role: { userId: u.id, role } },
		create: { userId: u.id, role },
		update: {},
	});
	return u;
}

try {
	const district = await prisma.district.findFirst({
		where: { isLive: true },
		orderBy: { nameEn: 'asc' },
	});
	if (!district) throw new Error('No live district — run: pnpm --filter @qareebgo/api db:seed');
	const lat = Number(arg('lat') ?? district.centerLat);
	const lng = Number(arg('lng') ?? district.centerLng);
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
		throw new Error('Usage: accounts:test -- --lat <latitude> --lng <longitude>');

	// Buyer: saved address ~500 m from the shop.
	const buyer = await user(PHONES.buyer, 'Test Buyer', 'BUYER');
	const point = { lat: lat + 0.0045, lng };
	const address = await prisma.address.findFirst({ where: { userId: buyer.id, deletedAt: null } });
	if (address)
		await prisma.address.update({
			where: { id: address.id },
			data: { ...point, districtId: district.id, isDefault: true },
		});
	else
		await prisma.address.create({
			data: {
				userId: buyer.id,
				districtId: district.id,
				landmarkText: 'Test house, near the main road',
				areaName: 'Test area',
				label: 'HOME',
				isDefault: true,
				...point,
			},
		});

	// Shop owner: an open, verified shop with products.
	const owner = await user(PHONES.shop, 'Test Shop Owner', 'SHOP_OWNER');
	const shopData = {
		districtId: district.id,
		name: 'Test Kiryana Store',
		nameUr: 'ٹیسٹ کریانہ اسٹور',
		shopType: 'Grocery',
		lat,
		lng,
		landmarkText: 'Main bazaar (test shop)',
		phonePublic: PHONES.shop,
		status: 'ACTIVE' as const,
		isOpen: true,
		deliveryMode: 'BOTH' as const,
		maxDeliveryKm: 20,
	};
	const shop = await prisma.shop.upsert({
		where: { ownerUserId: owner.id },
		create: { ownerUserId: owner.id, slug: `test-kiryana-${owner.id.slice(-6)}`, ...shopData },
		update: shopData,
	});
	if ((await prisma.product.count({ where: { shopId: shop.id } })) === 0) {
		const categories = await prisma.category.findMany({
			where: { level: 3, isActive: true, isRestricted: false, path: { startsWith: 'grocery.' } },
			orderBy: { path: 'asc' },
			take: 8,
		});
		for (const [i, c] of categories.entries())
			await prisma.product.create({
				data: {
					shopId: shop.id,
					districtId: district.id,
					categoryId: c.id,
					name: c.nameEn,
					nameUr: c.nameUr,
					pricePaisa: BigInt((150 + i * 120) * 100),
					stockMode: 'TOGGLE',
					inStock: true,
					status: 'ACTIVE',
				},
			});
	}

	// Rider: verified, offline until he taps "Go online".
	const riderUser = await user(PHONES.rider, 'Test Rider', 'RIDER');
	const riderData = {
		districtId: district.id,
		vehicleClass: 'BIKE' as const,
		vehicleNumber: 'TEST-001',
		status: 'ACTIVE' as const,
	};
	await prisma.riderProfile.upsert({
		where: { userId: riderUser.id },
		create: { userId: riderUser.id, ...riderData },
		update: riderData,
	});

	console.log(`Ready at ${lat.toFixed(5)}, ${lng.toFixed(5)} (district: ${district.nameEn})`);
	console.log('  Buyer       03000000001');
	console.log('  Shop owner  03000000002  — shop "Test Kiryana Store", open, 8 products');
	console.log('  Rider       03000000003  — verified, tap "Go online" in Jobs');
	console.log(
		'Log in with the password you set (TEST_ACCOUNTS_PASSWORD / --password, dev default otherwise).',
	);
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
} finally {
	await prisma.$disconnect();
}
