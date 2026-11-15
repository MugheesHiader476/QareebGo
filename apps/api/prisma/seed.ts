/**
 * Starter data (roadmap task 1.2). Safe to run any number of times — every step is an upsert.
 *   pnpm --filter @qareebgo/api db:seed
 *
 * Creates: app settings (timers, limits, tiers), the launch district + one service area,
 * the default commission rule, delivery fee rules, QareebGo's own ledger accounts, and the
 * first SUPER_ADMIN from SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD.
 * Categories and keywords come later (task 2.1).
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { DEFAULT_DELIVERY_FEE_RULES, VehicleClass } from '@qareebgo/shared';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { DEFAULT_APP_SETTINGS } from '../src/settings/defaults.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});

/** Placeholder until the owner names the launch district (open question Q-01). */
const LAUNCH_DISTRICT = {
	slug: 'launch-district',
	nameEn: 'Launch District',
	nameUr: 'ابتدائی ضلع',
	province: 'Punjab',
	centerLat: 31.5204,
	centerLng: 74.3587,
};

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
	const district = await prisma.district.upsert({
		where: { slug: LAUNCH_DISTRICT.slug },
		create: { ...LAUNCH_DISTRICT, isLive: true },
		update: {},
	});
	const existingArea = await prisma.serviceArea.count({ where: { districtId: district.id } });
	if (existingArea === 0) {
		// A ~30 km square around the centre until real boundaries are drawn in the admin panel.
		const d = 0.15;
		const { centerLat: lat, centerLng: lng } = LAUNCH_DISTRICT;
		await prisma.$executeRaw`
			INSERT INTO service_areas (id, district_id, name, name_ur, boundary, is_active, updated_at)
			VALUES (gen_random_uuid(), ${district.id}::uuid, 'Main town', 'مرکزی شہر',
				ST_Multi(ST_MakeEnvelope(${lng - d}, ${lat - d}, ${lng + d}, ${lat + d}, 4326))::geography,
				true, now())`;
	}
	console.log(`district: ${district.nameEn} (${district.id})`);
	return district;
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

async function main() {
	await seedSettings();
	const district = await seedDistrict();
	await seedPricing(district.id);
	await seedLedgerAccounts();
	await seedSuperAdmin();
}

main()
	.catch((error: unknown) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => prisma.$disconnect());
