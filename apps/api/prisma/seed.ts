/**
 * Starter data (roadmap task 1.2). Safe to run any number of times — every step is an upsert.
 *   pnpm --filter @qareebgo/api db:seed
 *
 * Creates: app settings (timers, limits, tiers), the launch district (Jhang) + one service area,
 * the default commission rule, delivery fee rules, QareebGo's own ledger accounts, the category
 * tree + keywords from @qareebgo/category-seed (task 2.1), and the first SUPER_ADMIN from
 * SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD.
 * Rows that already exist are never overwritten, so changes made in the admin panel survive.
 */
import { existsSync, readFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { categoryTree, flattenTree } from '@qareebgo/category-seed';
import {
	csvToRecords,
	DEFAULT_DELIVERY_FEE_RULES,
	masterProductImportRow,
	VehicleClass,
} from '@qareebgo/shared';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { DEFAULT_APP_SETTINGS } from '../src/settings/defaults.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});

/** Launch district chosen by the owner (Q-01 → D-046). */
const LAUNCH_DISTRICT = {
	slug: 'jhang',
	nameEn: 'Jhang',
	nameUr: 'جھنگ',
	province: 'Punjab',
	centerLat: 31.2681,
	centerLng: 72.3181,
};
/** The district the seed created before Q-01 was answered; renamed to Jhang in place. */
const OLD_PLACEHOLDER_SLUG = 'launch-district';

const PLATFORM_ACCOUNTS = [
	{ code: 'PLATFORM:CASH', type: 'ASSET' },
	{ code: 'PLATFORM:COMMISSION_REVENUE', type: 'REVENUE' },
	{ code: 'PLATFORM:DELIVERY_REVENUE', type: 'REVENUE' },
	{ code: 'PLATFORM:ORDER_CLEARING', type: 'LIABILITY' },
	{ code: 'PLATFORM:REFUNDS_EXPENSE', type: 'EXPENSE' },
] as const;

async function seedSettings() {
	for (const [key, value] of Object.entries(DEFAULT_APP_SETTINGS)) {
		// Never overwrite a value an admin has already changed.
		await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: {} });
	}
	console.log(`settings: ${Object.keys(DEFAULT_APP_SETTINGS).length} keys`);
}

async function seedDistrict() {
	const placeholder = await prisma.district.findUnique({ where: { slug: OLD_PLACEHOLDER_SLUG } });
	if (placeholder) {
		await prisma.district.update({ where: { id: placeholder.id }, data: LAUNCH_DISTRICT });
		await prisma.serviceArea.deleteMany({ where: { districtId: placeholder.id } });
		console.log('district: placeholder renamed to Jhang; its service area will be redrawn');
	}
	const district = await prisma.district.upsert({
		where: { slug: LAUNCH_DISTRICT.slug },
		create: { ...LAUNCH_DISTRICT, isLive: true },
		update: {},
	});
	const existingArea = await prisma.serviceArea.count({ where: { districtId: district.id } });
	if (existingArea === 0) {
		// A rough box (~25 km) around Jhang city until real boundaries are drawn in the admin panel.
		const d = 0.12;
		const { centerLat: lat, centerLng: lng } = LAUNCH_DISTRICT;
		await prisma.$executeRaw`
			INSERT INTO service_areas (id, district_id, name, name_ur, boundary, is_active, updated_at)
			VALUES (gen_random_uuid(), ${district.id}::uuid, 'Jhang city', 'جھنگ شہر',
				ST_Multi(ST_MakeEnvelope(${lng - d}, ${lat - d}, ${lng + d}, ${lat + d}, 4326))::geography,
				true, now())`;
	}
	console.log(`district: ${district.nameEn} (${district.id})`);
	return district;
}

/** Category tree + keywords (task 2.1). New nodes and words are added; existing ones are kept. */
async function seedCategories() {
	const idBySlug = new Map<string, string>();
	let keywords = 0;
	for (const row of flattenTree(categoryTree)) {
		const parentId = row.parentSlug ? idBySlug.get(row.parentSlug) : null;
		const category = await prisma.category.upsert({
			where: { slug: row.slug },
			create: {
				slug: row.slug,
				parentId,
				path: row.path,
				level: row.level,
				nameEn: row.nameEn,
				nameUr: row.nameUr,
				nameRoman: row.nameRoman,
				iconKey: row.iconKey,
				defaultSizeClass: row.defaultSizeClass,
				requiresVehicle: row.requiresVehicle,
				isRestricted: row.isRestricted,
				sortOrder: row.sortOrder,
			},
			update: {},
		});
		idBySlug.set(row.slug, category.id);
		if (row.keywords.length) {
			const result = await prisma.categoryKeyword.createMany({
				data: row.keywords.map((k) => ({
					categoryId: category.id,
					term: k.term.trim().toLowerCase(),
					lang: k.lang,
					weight: 2,
				})),
				skipDuplicates: true,
			});
			keywords += result.count;
		}
	}
	console.log(`categories: ${idBySlug.size} nodes, ${keywords} new keywords`);
}

async function seedPricing(districtId: string) {
	const globalRule = await prisma.commissionRule.findFirst({ where: { scope: 'GLOBAL' } });
	if (!globalRule) {
		await prisma.commissionRule.create({ data: { scope: 'GLOBAL', rateBps: 500 } });
	}
	for (const vehicle of VehicleClass.values) {
		const exists = await prisma.deliveryFeeRule.findFirst({
			where: { districtId, vehicleClass: vehicle },
		});
		if (exists) continue;
		const rule = DEFAULT_DELIVERY_FEE_RULES[vehicle];
		await prisma.deliveryFeeRule.create({
			data: {
				districtId,
				vehicleClass: vehicle,
				basePaisa: BigInt(rule.basePaisa),
				perKmPaisa: BigInt(rule.perKmPaisa),
				minPaisa: BigInt(rule.minPaisa),
				freeKm: rule.freeKm,
				platformCutBps: rule.platformCutBps,
				nightSurchargeBps: rule.nightSurchargeBps,
			},
		});
	}
	console.log('pricing: global commission 5 % + bike/rickshaw/pickup fee rules');
}

async function seedLedgerAccounts() {
	for (const account of PLATFORM_ACCOUNTS) {
		await prisma.ledgerAccount.upsert({
			where: { code: account.code },
			create: { code: account.code, ownerType: 'PLATFORM', type: account.type },
			update: {},
		});
	}
	console.log(`ledger: ${PLATFORM_ACCOUNTS.length} platform accounts`);
}

async function seedSuperAdmin() {
	const email = process.env.SEED_SUPER_ADMIN_EMAIL;
	const password = process.env.SEED_SUPER_ADMIN_PASSWORD;
	if (!email || !password) {
		console.log('super admin: skipped (SEED_SUPER_ADMIN_EMAIL / _PASSWORD not set)');
		return;
	}
	if (password.length < 12)
		throw new Error('SEED_SUPER_ADMIN_PASSWORD must be at least 12 characters');
	const existing = await prisma.adminUser.findUnique({ where: { email } });
	if (existing) {
		console.log('super admin: already exists');
		return;
	}
	await prisma.adminUser.create({
		data: {
			email,
			fullName: 'Super Admin',
			passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
			adminRole: 'SUPER_ADMIN',
		},
	});
	console.log('super admin: created (2-step code is set up on first login)');
}

/** Starter master catalog (task 2.10). Adds items that are not there yet; never edits existing ones. */
async function seedMasterStarter() {
	const file = new URL(
		'../../../packages/category-seed/master-products.starter.csv',
		import.meta.url,
	);
	if (!existsSync(file)) return;
	const leaves = new Map(
		(
			await prisma.category.findMany({
				where: { level: 3 },
				select: { id: true, slug: true, defaultSizeClass: true },
			})
		).map((c) => [c.slug, c]),
	);
	let added = 0;
	for (const raw of csvToRecords(readFileSync(file, 'utf8'))) {
		const row = masterProductImportRow.parse(raw);
		const category = leaves.get(row.categorySlug);
		if (!category) continue;
		const exists = await prisma.masterProduct.findFirst({
			where: { categoryId: category.id, nameEn: { equals: row.nameEn, mode: 'insensitive' } },
		});
		if (exists) continue;
		await prisma.masterProduct.create({
			data: {
				categoryId: category.id,
				nameEn: row.nameEn,
				nameUr: row.nameUr ?? null,
				nameRoman: row.nameRoman ?? null,
				brand: row.brand ?? null,
				unitLabel: row.unitLabel ?? null,
				barcode: row.barcode ?? null,
				sizeClass: row.sizeClass ?? category.defaultSizeClass,
				weightGrams: row.weightGrams ?? null,
			},
		});
		added += 1;
	}
	console.log(`master catalog: ${added} starter items added`);
}

async function main() {
	await seedSettings();
	const district = await seedDistrict();
	await seedPricing(district.id);
	await seedLedgerAccounts();
	await seedCategories();
	await seedMasterStarter();
	await seedSuperAdmin();
}

main()
	.catch((error: unknown) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => prisma.$disconnect());
