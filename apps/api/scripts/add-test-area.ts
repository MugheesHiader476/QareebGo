/**
 * DEVELOPMENT ONLY: adds a small square service area around a GPS point, inside the launch
 * district, so the owner can test the app (shop wizard, addresses) from where he is.
 *   pnpm --filter @qareebgo/api area:add-test -- --lat 31.52 --lng 74.35 --km 3
 * Remove later with: --remove (deletes every area named "Test area …").
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (process.env.NODE_ENV === 'production') {
	console.error('Refusing to run: this script is for development only.');
	process.exit(1);
}

const args = new Map<string, string>();
const argv = process.argv.slice(2).filter((a) => a !== '--');
for (let i = 0; i < argv.length; i += 1) {
	const key = argv[i] as string;
	if (key === '--remove') args.set('remove', 'yes');
	else if (key.startsWith('--')) args.set(key.slice(2), argv[(i += 1)] ?? '');
}

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});

async function main() {
	if (args.get('remove')) {
		const removed = await prisma.serviceArea.deleteMany({
			where: { name: { startsWith: 'Test area' } },
		});
		console.log(`removed ${removed.count} test area(s)`);
		return;
	}
	const lat = Number(args.get('lat'));
	const lng = Number(args.get('lng'));
	const km = Number(args.get('km') ?? 3);
	if (
		!Number.isFinite(lat) ||
		!Number.isFinite(lng) ||
		Math.abs(lat) > 90 ||
		Math.abs(lng) > 180 ||
		!(km > 0 && km <= 20)
	) {
		console.error('Usage: area:add-test -- --lat <latitude> --lng <longitude> [--km 1-20]');
		process.exitCode = 1;
		return;
	}
	const district = await prisma.district.findUnique({
		where: { slug: args.get('district') ?? 'jhang' },
	});
	if (!district) throw new Error('District not found — run db:seed first');
	const dLat = km / 111;
	const dLng = km / (111 * Math.cos((lat * Math.PI) / 180));
	const name = `Test area ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
	await prisma.$executeRaw`
		INSERT INTO service_areas (id, district_id, name, name_ur, boundary, is_active, updated_at)
		VALUES (gen_random_uuid(), ${district.id}::uuid, ${name}, 'ٹیسٹ علاقہ',
			ST_Multi(ST_MakeEnvelope(${lng - dLng}, ${lat - dLat}, ${lng + dLng}, ${lat + dLat}, 4326))::geography,
			true, now())`;
	console.log(
		`added "${name}" (±${km} km) to ${district.nameEn}. Remove later with: area:add-test -- --remove`,
	);
}

main()
	.catch((error: unknown) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => prisma.$disconnect());
