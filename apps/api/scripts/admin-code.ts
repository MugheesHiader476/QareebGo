/**
 * DEVELOPMENT ONLY: prints the current 6-digit 2-step login code for a staff account on THIS
 * machine's database, so the owner can log in to the local admin panel without the phone app.
 *   pnpm --filter @qareebgo/api admin:code                  (the seeded super admin)
 *   pnpm --filter @qareebgo/api admin:code -- --email x@y   (another staff account)
 * Prints only the code (valid ~30 s), never the secret. Refuses to run in production.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { generate } from 'otplib';
import { decrypt } from '../src/common/crypto.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (process.env.NODE_ENV === 'production') {
	console.error('Refusing to run: this script is for development only.');
	process.exit(1);
}

const argv = process.argv.slice(2).filter((a) => a !== '--');
const i = argv.indexOf('--email');
const email = (i >= 0 ? argv[i + 1] : process.env.SEED_SUPER_ADMIN_EMAIL)?.toLowerCase();
if (!email) {
	console.error('No email: pass --email or set SEED_SUPER_ADMIN_EMAIL in apps/api/.env');
	process.exit(1);
}

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});
try {
	const admin = await prisma.adminUser.findUnique({ where: { email } });
	if (!admin) throw new Error('No staff account with that email.');
	if (!admin.totpSecretEnc || !admin.totpEnabledAt)
		throw new Error('2-step login is not set up yet: log in once and scan the QR code.');
	const secret = decrypt(process.env.DATA_ENCRYPTION_KEY as string, admin.totpSecretEnc);
	const code = await generate({ secret });
	const left = 30 - (Math.floor(Date.now() / 1000) % 30);
	console.log(`Login code: ${code}  (valid for about ${left} s)`);
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
} finally {
	await prisma.$disconnect();
}
