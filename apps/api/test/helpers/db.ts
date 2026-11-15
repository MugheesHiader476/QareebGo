/** Test data helpers: wipe everything between tests and create the minimum starter rows. */
import type { PrismaService } from '../../src/prisma/prisma.service.js';
import type { RedisService } from '../../src/redis/redis.service.js';

const KEEP = new Set(['_prisma_migrations', 'spatial_ref_sys']);

/** Empties every table (TRUNCATE is allowed on append-only tables; UPDATE/DELETE are not). */
export async function resetDatabase(prisma: PrismaService, redis?: RedisService): Promise<void> {
	const rows = await prisma.$queryRaw<{ tablename: string }[]>`
		SELECT tablename FROM pg_tables
		WHERE schemaname = 'public' AND tablename NOT LIKE 'location_pings_%'`;
	const tables = rows.map((r) => r.tablename).filter((t) => !KEEP.has(t));
	if (tables.length) {
		await prisma.$executeRawUnsafe(
			`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
		);
	}
	if (redis) await redis.client.flushdb();
}

/** A live district with a ~30 km service area around Lahore coordinates. */
export async function createDistrict(prisma: PrismaService, slug = 'test-district') {
	const district = await prisma.district.create({
		data: {
			slug,
			nameEn: 'Test District',
			nameUr: 'ٹیسٹ',
			province: 'Punjab',
			centerLat: 31.52,
			centerLng: 74.35,
			isLive: true,
		},
	});
	await prisma.$executeRaw`
		INSERT INTO service_areas (id, district_id, name, boundary, updated_at)
		VALUES (gen_random_uuid(), ${district.id}::uuid, 'Main town',
			ST_Multi(ST_MakeEnvelope(74.2, 31.37, 74.5, 31.67, 4326))::geography, now())`;
	return district;
}
