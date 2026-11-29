/**
 * DEVELOPMENT ONLY: gives the test rider (0300 0000003) a real delivery job to try the live map.
 * It puts the test shop ~1 km from the rider and the test buyer's address ~2.5 km away, then runs
 * the normal flow through the running API (buyer orders → shop accepts → packs → requests a rider),
 * so every rule, event and notification is the real one. The offer rings on the rider's phone.
 *   pnpm --filter @qareebgo/api job:test                 (near the rider's last position)
 *   pnpm --filter @qareebgo/api job:test -- --lat 33.68 --lng 73.04
 * Needs: the API running, `accounts:test` done, the rider ONLINE in the app (location fresh).
 * Refuses to run in production.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (process.env.NODE_ENV === 'production') {
	console.error('Refusing to run: this script is for development only.');
	process.exit(1);
}

const argv = process.argv.slice(2).filter((a) => a !== '--');
const arg = (n: string) => {
	const i = argv.indexOf(`--${n}`);
	return i >= 0 ? argv[i + 1] : undefined;
};
const API = (process.env.TEST_API_URL ?? `http://127.0.0.1:${process.env.PORT ?? 4000}/v1`).replace(
	/\/$/,
	'',
);
const CODE = process.env.DEV_FIXED_OTP;
const PHONES = { buyer: '+923000000001', shop: '+923000000002', rider: '+923000000003' };

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});
const redis = new Redis(process.env.REDIS_URL as string);

async function call<T>(
	method: string,
	path: string,
	token?: string,
	body?: unknown,
	key?: string,
): Promise<T> {
	const res = await fetch(`${API}${path}`, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...(key ? { 'Idempotency-Key': key } : {}),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
	return (text ? JSON.parse(text) : undefined) as T;
}

async function login(phone: string, accountType: 'BUYER' | 'SHOP_OWNER') {
	await redis.del(`otp:resend:${phone}`);
	const { requestId } = await call<{ requestId: string }>('POST', '/auth/otp/request', undefined, {
		phone: `0${phone.slice(3)}`,
	});
	const r = await call<{ tokens: { accessToken: string } }>('POST', '/auth/otp/verify', undefined, {
		requestId,
		code: CODE,
		accountType,
	});
	return r.tokens.accessToken;
}

try {
	if (!CODE) throw new Error('DEV_FIXED_OTP is not set in apps/api/.env');
	const rider = await prisma.riderProfile.findFirst({
		where: { user: { phoneE164: PHONES.rider } },
		select: { lastLat: true, lastLng: true, lastSeenAt: true, availability: true, status: true },
	});
	if (!rider) throw new Error('No test rider — run: pnpm --filter @qareebgo/api accounts:test');
	const lat = Number(arg('lat') ?? rider.lastLat);
	const lng = Number(arg('lng') ?? rider.lastLng);
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0))
		throw new Error(
			'No rider position yet: open the app as the rider and tap "Go online" (or pass --lat/--lng).',
		);

	// Place the shop ~1 km and the buyer ~2.5 km from the rider (test accounts only).
	const shopPoint = { lat: lat + 0.007, lng: lng + 0.005 };
	const dropPoint = { lat: lat + 0.02, lng: lng + 0.014 };
	const shop = await prisma.shop.findFirst({ where: { owner: { phoneE164: PHONES.shop } } });
	if (!shop) throw new Error('No test shop — run: pnpm --filter @qareebgo/api accounts:test');
	await prisma.shop.update({
		where: { id: shop.id },
		data: { ...shopPoint, isOpen: true, status: 'ACTIVE', maxDeliveryKm: 20, deliveryMode: 'BOTH' },
	});
	const buyer = await prisma.user.findUniqueOrThrow({ where: { phoneE164: PHONES.buyer } });
	const address = await prisma.address.findFirst({
		where: { userId: buyer.id, deletedAt: null, isDefault: true },
	});
	if (!address) throw new Error('The test buyer has no address — run accounts:test');
	await prisma.address.update({ where: { id: address.id }, data: dropPoint });
	const product = await prisma.product.findFirst({
		where: { shopId: shop.id, status: 'ACTIVE', inStock: true },
		orderBy: { pricePaisa: 'asc' },
	});
	if (!product) throw new Error('The test shop has no product in stock — run accounts:test');

	// The real flow, through the API.
	const buyerToken = await login(PHONES.buyer, 'BUYER');
	const shopToken = await login(PHONES.shop, 'SHOP_OWNER');
	const quote = await call<{ quoteId: string; canOrder: boolean; problems: string[] }>(
		'POST',
		'/checkout/quote',
		buyerToken,
		{ shopId: shop.id, items: [{ productId: product.id, quantity: 2 }], addressId: address.id },
	);
	if (!quote.canOrder) throw new Error(`Cannot order: ${quote.problems.join(', ')}`);
	const order = await call<{ id: string; orderNo: string }>(
		'POST',
		'/orders',
		buyerToken,
		{ quoteId: quote.quoteId, paymentMethod: 'COD' },
		`test-job-${quote.quoteId}`,
	);
	await call('POST', `/shop/orders/${order.id}/accept`, shopToken, { prepMinutes: 5 });
	await call('POST', `/shop/orders/${order.id}/ready`, shopToken);
	await call('POST', `/shop/orders/${order.id}/request-rider`, shopToken, {
		sizeClass: 'S',
		packagesCount: 1,
	});

	const fresh = rider.lastSeenAt && Date.now() - rider.lastSeenAt.getTime() < 120_000;
	console.log(
		`Job created: order ${order.orderNo} (shop ~1 km, buyer ~2.5 km from ${lat.toFixed(5)}, ${lng.toFixed(5)})`,
	);
	console.log(
		rider.status === 'ACTIVE' && rider.availability === 'ONLINE' && fresh
			? 'The offer is ringing on the rider phone now — tap Accept to open the live map.'
			: 'The rider looks offline or its location is older than 2 minutes: open the app as the rider and tap "Go online" — the search keeps trying (3 → 6 → 10 km → whole district).',
	);
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
} finally {
	await prisma.$disconnect();
	redis.disconnect();
}
