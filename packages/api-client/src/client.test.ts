import type { AuthTokens } from '@qareebgo/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type TokenStore } from './client';

const tokens = (n: number): AuthTokens => ({
	accessToken: `access-${n}`,
	accessTokenExpiresIn: 900,
	refreshToken: `refresh-token-number-${n}-xxxxxxxx`,
	refreshTokenExpiresAt: '2030-01-01T00:00:00.000Z',
});

function memoryStore(initial: AuthTokens | null = null): TokenStore & { value: AuthTokens | null } {
	return {
		value: initial,
		async get() {
			return this.value;
		},
		async set(t) {
			this.value = t;
		},
		async clear() {
			this.value = null;
		},
	};
}

const json = (status: number, body: unknown) =>
	new Response(status === 204 ? null : JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

const me = {
	id: '01a1dd00-0000-7000-8000-000000000001',
	phone: '+923000000001',
	fullName: null,
	preferredLang: 'ur',
	status: 'ACTIVE',
	roles: ['BUYER'],
	accountType: 'BUYER',
	capabilities: ['buyer'],
	needsProfile: true,
	defaultAddressId: null,
	phoneVerified: false,
	hasPassword: true,
};

describe('api client', () => {
	it('an empty 304 from a device cache is asked again with no-cache (not an error)', async () => {
		const store = memoryStore();
		await store.set(tokens(1));
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 304 }))
			.mockResolvedValueOnce(json(200, me));
		const api = createApiClient({ baseUrl: 'http://x/v1', tokens: store, fetch: fetchMock });
		await expect(api.me.get()).resolves.toMatchObject({ id: me.id });
		const [, retry] = fetchMock.mock.calls[1] as [string, RequestInit];
		expect(retry.headers).toMatchObject({ 'Cache-Control': 'no-cache' });
	});

	it('validates input before sending (a bad phone never reaches the network)', async () => {
		const fetchMock = vi.fn();
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(),
			fetch: fetchMock,
		});
		await expect(api.auth.login({ phone: '123', password: 'x-pass-word' })).rejects.toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('normalises the phone, sends the app version, and stores tokens after login', async () => {
		const store = memoryStore();
		const fetchMock = vi.fn().mockResolvedValueOnce(
			json(200, {
				tokens: tokens(1),
				user: me,
				isNewUser: true,
				recoveryCode: 'ABCD-EFGH-JKLM-NPQR',
			}),
		);
		const api = createApiClient({
			baseUrl: 'http://x/v1/',
			tokens: store,
			fetch: fetchMock,
			appVersion: '0.1.0',
		});

		const result = await api.auth.register({
			phone: '0300 0000001',
			password: 'green-tea-2026',
			accountType: 'BUYER',
		});
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('http://x/v1/auth/register');
		expect(JSON.parse(init.body as string)).toEqual({
			phone: '+923000000001',
			password: 'green-tea-2026',
			accountType: 'BUYER',
			device: { platform: 'android' },
		});
		expect((init.headers as Record<string, string>)['X-App-Version']).toBe('0.1.0');
		expect(result.recoveryCode).toBe('ABCD-EFGH-JKLM-NPQR');
		expect(result.isNewUser).toBe(true);
		expect(store.value?.accessToken).toBe('access-1');
	});

	it('refreshes once on 401 and retries, even with parallel requests', async () => {
		const store = memoryStore(tokens(1));
		const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
			const auth = (init.headers as Record<string, string>).Authorization;
			if (url.endsWith('/auth/refresh')) return json(200, tokens(2));
			return auth === 'Bearer access-2'
				? json(200, me)
				: json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
		});
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: store,
			fetch: fetchMock as typeof fetch,
		});
		const [a, b] = await Promise.all([api.me.get(), api.me.get()]);
		expect(a.id).toBe(me.id);
		expect(b.id).toBe(me.id);
		expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(
			1,
		);
		expect(store.value?.accessToken).toBe('access-2');
	});

	it('ends the session when refresh is refused', async () => {
		const store = memoryStore(tokens(1));
		const ended = vi.fn();
		const fetchMock = vi.fn(async (url: string) =>
			url.endsWith('/auth/refresh')
				? json(401, { error: { code: 'REFRESH_REUSED', message: 'x' } })
				: json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }),
		);
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: store,
			fetch: fetchMock as typeof fetch,
			onSessionEnded: ended,
		});
		await expect(api.me.get()).rejects.toMatchObject({ status: 401 });
		expect(store.value).toBeNull();
		expect(ended).toHaveBeenCalledWith('REFRESH_REUSED');
	});

	it('turns API errors and network failures into friendly ApiErrors', async () => {
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(),
			fetch: vi
				.fn()
				.mockResolvedValueOnce(
					json(429, {
						error: {
							code: 'LOGIN_LOCKED',
							message: 'Too many wrong passwords',
							details: { retryAfterSeconds: 40 },
						},
					}),
				)
				.mockRejectedValueOnce(new TypeError('Network request failed')),
		});
		const creds = { phone: '03000000001', password: 'green-tea-2026' };
		await expect(api.auth.login(creds)).rejects.toMatchObject({
			code: 'LOGIN_LOCKED',
			details: { retryAfterSeconds: 40 },
		});
		const offline = await api.auth.login(creds).catch((e: ApiError) => e);
		expect(offline).toBeInstanceOf(ApiError);
		expect((offline as ApiError).isNetwork).toBe(true);
	});

	it('rejects replies that do not match the contract', async () => {
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: vi.fn().mockResolvedValue(json(200, { id: 'not-a-uuid' })),
		});
		await expect(api.me.get()).rejects.toMatchObject({ code: 'CONTRACT_MISMATCH' });
	});

	it('a blocked account clears the session; no token means no request', async () => {
		const store = memoryStore(tokens(1));
		const ended = vi.fn();
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: store,
			onSessionEnded: ended,
			fetch: vi
				.fn()
				.mockResolvedValue(json(403, { error: { code: 'ACCOUNT_BLOCKED', message: 'blocked' } })),
		});
		await expect(api.me.get()).rejects.toMatchObject({ code: 'ACCOUNT_BLOCKED' });
		expect(store.value).toBeNull();
		await expect(api.me.get()).rejects.toMatchObject({ status: 401 });
		expect(ended).toHaveBeenCalledWith('NO_SESSION');
	});

	it('addresses and geo helpers call the right endpoints', async () => {
		const address = {
			id: '01a1dd00-0000-7000-8000-0000000000bb',
			label: 'HOME',
			landmarkText: 'Near mosque',
			areaName: null,
			lat: 31.5,
			lng: 74.3,
			contactPhone: null,
			isDefault: true,
			districtId: '01a1dd00-0000-7000-8000-0000000000cc',
			districtNameEn: 'Test',
			districtNameUr: 'ٹیسٹ',
		};
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(200, { inServiceArea: false, district: null, serviceArea: null }))
			.mockResolvedValueOnce(json(201, address))
			.mockResolvedValueOnce(json(200, { items: [address] }))
			.mockResolvedValueOnce(json(204, null))
			.mockResolvedValueOnce(json(200, { items: [] }));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect((await api.geo.resolve(31.5, 74.3)).inServiceArea).toBe(false);
		expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://x/v1/geo/resolve?lat=31.5&lng=74.3');
		expect(
			(await api.addresses.create({ landmarkText: 'Near mosque', lat: 31.5, lng: 74.3 })).isDefault,
		).toBe(true);
		expect(await api.addresses.list()).toHaveLength(1);
		await api.addresses.remove(address.id);
		expect(await api.geo.districts()).toEqual([]);
	});

	it('profile, device, address edit and logout requests', async () => {
		const store = memoryStore(tokens(1));
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(200, { ...me, fullName: 'Ahmed', needsProfile: false }))
			.mockResolvedValueOnce(json(204, null))
			.mockResolvedValueOnce(
				json(200, {
					...{
						id: '01a1dd00-0000-7000-8000-0000000000bb',
						label: 'SHOP',
						landmarkText: 'Main bazaar',
						areaName: null,
						lat: 31.5,
						lng: 74.3,
						contactPhone: null,
						isDefault: true,
						districtId: '01a1dd00-0000-7000-8000-0000000000cc',
						districtNameEn: 'T',
						districtNameUr: 'ٹ',
					},
				}),
			)
			.mockResolvedValueOnce(json(204, null));
		const api = createApiClient({ baseUrl: 'http://x/v1', tokens: store, fetch: fetchMock });
		expect((await api.me.update({ fullName: 'Ahmed' })).fullName).toBe('Ahmed');
		await api.me.updateDevice({ appVersion: '0.1.0' });
		expect(
			(await api.addresses.update('01a1dd00-0000-7000-8000-0000000000bb', { label: 'SHOP' })).label,
		).toBe('SHOP');
		await api.auth.logout();
		expect(store.value).toBeNull();
		expect(
			fetchMock.mock.calls.map(
				([u, i]) => `${(i as RequestInit).method} ${String(u).replace('http://x/v1', '')}`,
			),
		).toEqual([
			'PATCH /me',
			'PUT /me/device',
			'PATCH /me/addresses/01a1dd00-0000-7000-8000-0000000000bb',
			'POST /auth/logout',
		]);
	});

	it('keeps the session when the refresh fails only because of no internet', async () => {
		const store = memoryStore(tokens(1));
		const ended = vi.fn();
		const fetchMock = vi.fn(async (url: string) => {
			if (url.endsWith('/auth/refresh')) throw new TypeError('offline');
			return json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
		});
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: store,
			fetch: fetchMock as typeof fetch,
			onSessionEnded: ended,
		});
		await expect(api.me.get()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
		expect(store.value?.accessToken).toBe('access-1');
		expect(ended).not.toHaveBeenCalled();
		expect(await api.refreshTokens().catch(() => 'offline')).toBe('offline');
		const empty = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(),
			fetch: fetchMock as typeof fetch,
		});
		expect(await empty.refreshTokens()).toBeNull();
	});

	it('handles non-JSON error bodies', async () => {
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(),
			fetch: vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })),
		});
		await expect(api.geo.districts()).rejects.toMatchObject({ status: 502, code: 'HTTP_502' });
	});
});

describe('api client: shop and products (M2)', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const product = {
		id,
		name: 'Dalda 1L',
		nameUr: null,
		description: null,
		unitLabel: '1 litre',
		pricePaisa: 60_000,
		compareAtPaisa: null,
		stockMode: 'TOGGLE',
		inStock: true,
		stockQty: null,
		sizeClass: 'M',
		weightGrams: null,
		status: 'ACTIVE',
		moderationNote: null,
		flagged: false,
		categoryId: id,
		categoryPath: 'grocery.oil-ghee.cooking-oil',
		categoryNameEn: 'Cooking oil',
		categoryNameUr: 'کوکنگ آئل',
		masterProductId: null,
		images: [],
		createdAt: '2026-11-18T10:00:00.000Z',
		updatedAt: '2026-11-18T10:00:00.000Z',
	};

	it('validates a product before sending and parses the reply', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json(201, product));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect(() => api.products.create({ name: 'Dalda', categoryId: id, pricePaisa: 10 })).toThrow();
		const created = await api.products.create({
			name: 'Dalda 1L',
			categoryId: id,
			pricePaisa: 60_000,
		});
		expect(created.pricePaisa).toBe(60_000);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe('http://x/v1/shop/products');
		expect(init.method).toBe('POST');
	});

	it('normalises the CNIC before sending; category tree needs no login', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(json(200, { shop: null, verification: null }))
			.mockResolvedValueOnce(json(200, { version: '1', items: [] }));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await api.shop.update({ cnic: '35202-1234567-3' });
		const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(JSON.parse(String(init.body))).toEqual({ cnic: '3520212345673' });
		await api.catalog.categories('01a1dd00-0000-7000-8000-000000000002');
		const [url, init2] = fetchMock.mock.calls[1] as [string, RequestInit];
		expect(String(url)).toContain('/categories?districtId=');
		expect((init2.headers as Record<string, string>).Authorization).toBeUndefined();
	});
});

describe('api client: every M2 call hits the right endpoint', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const shopReply = { shop: null, verification: null };
	const file = {
		id,
		purpose: 'KYC',
		status: 'READY',
		url: null,
		variants: null,
		width: 1,
		height: 1,
		rejectReason: null,
	};
	const page = { items: [], nextCursor: null };
	const suggestion = { suggestionId: id, source: 'NONE', masterProduct: null, suggestions: [] };

	const cases: [
		string,
		(api: ReturnType<typeof createApiClient>) => Promise<unknown>,
		string,
		string,
		unknown,
	][] = [
		[
			'files.uploadUrl',
			(a) => a.files.uploadUrl({ purpose: 'KYC', mime: 'image/jpeg', sizeBytes: 10 }),
			'POST',
			'/files/upload-url',
			{ fileId: id, url: 'http://s/x', method: 'PUT', headers: {}, expiresInSec: 300 },
		],
		['files.complete', (a) => a.files.complete(id), 'POST', `/files/${id}/complete`, file],
		['files.get', (a) => a.files.get(id), 'GET', `/files/${id}`, file],
		[
			'catalog.masterProducts',
			(a) => a.catalog.masterProducts({ q: 'tapal' }),
			'GET',
			'/catalog/master-products?q=tapal',
			page,
		],
		[
			'catalog.suggestCategory',
			(a) => a.catalog.suggestCategory({ text: 'cheeni' }),
			'POST',
			'/catalog/suggest-category',
			suggestion,
		],
		['shop.get', (a) => a.shop.get(), 'GET', '/shop', shopReply],
		[
			'shop.start',
			(a) =>
				a.shop.start({
					name: 'Ali Store',
					shopType: 'GROCERY',
					landmarkText: 'Near masjid',
					lat: 31.27,
					lng: 72.31,
				}),
			'POST',
			'/shop/onboarding',
			shopReply,
		],
		[
			'shop.attachDocument',
			(a) => a.shop.attachDocument({ docType: 'CNIC_FRONT', fileId: id }),
			'PUT',
			'/shop/onboarding/documents',
			shopReply,
		],
		['shop.submit', (a) => a.shop.submit(), 'POST', '/shop/onboarding/submit', shopReply],
		['shop.reapply', (a) => a.shop.reapply(), 'POST', '/shop/onboarding/reapply', shopReply],
		[
			'products.list',
			(a) => a.products.list({ status: 'ACTIVE' }),
			'GET',
			'/shop/products?status=ACTIVE',
			page,
		],
		[
			'products.setStock',
			(a) => a.products.setStock([{ id, inStock: false }]),
			'POST',
			'/shop/products/bulk-stock',
			{ updated: 1 },
		],
		['products.archive', (a) => a.products.archive(id), 'DELETE', `/shop/products/${id}`, null],
	];

	it.each(cases)('%s', async (_name, call, method, path, reply) => {
		const fetchMock = vi.fn().mockResolvedValue(json(reply === null ? 204 : 200, reply));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await call(api);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe(`http://x/v1${path}`);
		expect(init.method).toBe(method);
	});

	it('products.get and products.update parse the product', async () => {
		const product = {
			id,
			name: 'Dalda 1L',
			nameUr: null,
			description: null,
			unitLabel: null,
			pricePaisa: 60_000,
			compareAtPaisa: null,
			stockMode: 'TOGGLE',
			inStock: true,
			stockQty: null,
			sizeClass: 'M',
			weightGrams: null,
			status: 'ACTIVE',
			moderationNote: null,
			flagged: false,
			categoryId: id,
			categoryPath: 'a.b.c',
			categoryNameEn: 'Oil',
			categoryNameUr: 'تیل',
			masterProductId: null,
			images: [],
			createdAt: '2026-11-18T10:00:00.000Z',
			updatedAt: '2026-11-18T10:00:00.000Z',
		};
		const fetchMock = vi.fn().mockImplementation(async () => json(200, product));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect((await api.products.get(id)).name).toBe('Dalda 1L');
		expect((await api.products.update(id, { pricePaisa: 61_000 })).id).toBe(id);
		expect(() => api.products.update(id, {})).toThrow();
	});
});

describe('api client: M3 calls', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const any = (body: unknown) => vi.fn().mockResolvedValue(json(200, body));

	it('placing an order sends the Idempotency-Key header and refuses a malformed key', async () => {
		const fetchMock = vi.fn().mockResolvedValue(json(500, { error: { code: 'X', message: 'x' } }));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect(() => api.orders.place({ quoteId: id, paymentMethod: 'COD' }, 'short')).toThrow();
		await api.orders
			.place({ quoteId: id, paymentMethod: 'COD' }, 'checkout-key-0000001')
			.catch(() => undefined);
		const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe(
			'checkout-key-0000001',
		);
	});

	const shopReply = { shop: null, verification: null };
	const page = { items: [], nextCursor: null };
	const cases: [
		string,
		(api: ReturnType<typeof createApiClient>) => Promise<unknown>,
		string,
		string,
		unknown,
	][] = [
		[
			'browse.shops',
			(a) => a.browse.shops({ lat: 31, lng: 72 }),
			'GET',
			'/shops?lat=31&lng=72',
			page,
		],
		[
			'browse.products',
			(a) => a.browse.products({ lat: 31, lng: 72, q: 'cheeni' }),
			'GET',
			'/products?lat=31&lng=72&q=cheeni',
			page,
		],
		[
			'browse.suggest',
			(a) => a.browse.suggest('atta', 31, 72),
			'GET',
			'/search/suggest?q=atta&lat=31&lng=72',
			{ products: [], categories: [], shops: [] },
		],
		['orders.list', (a) => a.orders.list(), 'GET', '/orders', page],
		['shopOrders.list', (a) => a.shopOrders.list('new'), 'GET', '/shop/orders?tab=new', page],
		[
			'shopOrders.settings',
			(a) => a.shopOrders.settings({ isOpen: false }),
			'PATCH',
			'/shop',
			shopReply,
		],
		[
			'notifications.list',
			(a) => a.notifications.list(),
			'GET',
			'/notifications',
			{ ...page, unread: 0 },
		],
		['notifications.ack', (a) => a.notifications.ack(id), 'POST', '/notifications/ack', null],
		[
			'notifications.read',
			(a) => a.notifications.read(id),
			'POST',
			`/notifications/${id}/read`,
			null,
		],
		[
			'notifications.testRing',
			(a) => a.notifications.testRing(),
			'POST',
			'/notifications/test-ring',
			{ devices: 1, channel: 'orders' },
		],
		[
			'notifications.readAll',
			(a) => a.notifications.readAll(),
			'POST',
			'/notifications/read-all',
			null,
		],
	];

	it.each(cases)('%s', async (_n, call, method, path, reply) => {
		const fetchMock = reply === null ? vi.fn().mockResolvedValue(json(204, null)) : any(reply);
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await call(api);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe(`http://x/v1${path}`);
		expect(init.method).toBe(method);
	});

	it('shop order actions validate their input before sending', () => {
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: vi.fn(),
		});
		expect(() => api.shopOrders.accept(id, 2)).toThrow();
		expect(() => api.shopOrders.delivered(id, '12')).toThrow();
		expect(() => api.orders.quote({ shopId: id, addressId: id, items: [] })).toThrow();
	});
});

describe('api client: every M3 call uses the right method and path', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const cases: [
		string,
		(api: ReturnType<typeof createApiClient>) => Promise<unknown>,
		string,
		string,
	][] = [
		['browse.home', (a) => a.browse.home(31, 72), 'GET', '/home?lat=31&lng=72'],
		['browse.shop', (a) => a.browse.shop(id, 31, 72), 'GET', `/shops/${id}?lat=31&lng=72`],
		['browse.product', (a) => a.browse.product(id, 31, 72), 'GET', `/products/${id}?lat=31&lng=72`],
		[
			'orders.quote',
			(a) => a.orders.quote({ shopId: id, addressId: id, items: [{ productId: id, quantity: 1 }] }),
			'POST',
			'/checkout/quote',
		],
		['orders.get', (a) => a.orders.get(id), 'GET', `/orders/${id}`],
		['orders.cancel', (a) => a.orders.cancel(id, 'CHANGED_MIND'), 'POST', `/orders/${id}/cancel`],
		['shopOrders.get', (a) => a.shopOrders.get(id), 'GET', `/shop/orders/${id}`],
		['shopOrders.accept', (a) => a.shopOrders.accept(id, 15), 'POST', `/shop/orders/${id}/accept`],
		[
			'shopOrders.reject',
			(a) => a.shopOrders.reject(id, 'OUT_OF_STOCK'),
			'POST',
			`/shop/orders/${id}/reject`,
		],
		['shopOrders.ready', (a) => a.shopOrders.ready(id), 'POST', `/shop/orders/${id}/ready`],
		[
			'shopOrders.cancel',
			(a) => a.shopOrders.cancel(id, 'OTHER'),
			'POST',
			`/shop/orders/${id}/cancel`,
		],
		[
			'shopOrders.selfDeliver',
			(a) => a.shopOrders.selfDeliver(id),
			'POST',
			`/shop/orders/${id}/self-deliver`,
		],
		[
			'shopOrders.delivered',
			(a) => a.shopOrders.delivered(id, '1234'),
			'POST',
			`/shop/orders/${id}/delivered`,
		],
		[
			'shopOrders.failed',
			(a) => a.shopOrders.failed(id, 'BUYER_REFUSED'),
			'POST',
			`/shop/orders/${id}/failed`,
		],
		[
			'shopOrders.returned',
			(a) => a.shopOrders.returned(id),
			'POST',
			`/shop/orders/${id}/returned`,
		],
	];
	it.each(cases)('%s', async (_n, call, method, path) => {
		const fetchMock = vi.fn().mockResolvedValue(json(204, null));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await call(api);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe(`http://x/v1${path}`);
		expect(init.method).toBe(method);
	});
});

describe('api client: every M4 rider & delivery call uses the right method and path', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const at = { lat: 31.27, lng: 72.31 };
	const cases: [
		string,
		(api: ReturnType<typeof createApiClient>) => Promise<unknown>,
		string,
		string,
	][] = [
		[
			'shopOrders.requestRider',
			(a) => a.shopOrders.requestRider(id, { sizeClass: 'M' }),
			'POST',
			`/shop/orders/${id}/request-rider`,
		],
		[
			'shopOrders.retryDispatch',
			(a) => a.shopOrders.retryDispatch(id, 5000),
			'POST',
			`/shop/orders/${id}/dispatch/retry`,
		],
		[
			'shopOrders.cancelDispatch',
			(a) => a.shopOrders.cancelDispatch(id),
			'POST',
			`/shop/orders/${id}/dispatch/cancel`,
		],
		['rider.me', (a) => a.rider.me(), 'GET', '/rider'],
		[
			'rider.apply',
			(a) => a.rider.apply({ vehicleClass: 'BIKE', ...at }),
			'POST',
			'/rider/onboarding',
		],
		[
			'rider.update',
			(a) => a.rider.update({ vehicleNumber: 'LEB-1234' }),
			'PATCH',
			'/rider/onboarding',
		],
		[
			'rider.attachDocument',
			(a) => a.rider.attachDocument({ docType: 'DRIVING_LICENSE', fileId: id }),
			'PUT',
			'/rider/onboarding/documents',
		],
		['rider.submit', (a) => a.rider.submit(), 'POST', '/rider/onboarding/submit'],
		['rider.reapply', (a) => a.rider.reapply(), 'POST', '/rider/onboarding/reapply'],
		['rider.setOnline', (a) => a.rider.setOnline(true), 'POST', '/rider/availability'],
		[
			'rider.location',
			(a) => a.rider.location({ points: [{ ...at, at: '2026-11-20T10:00:00.000Z' }] }),
			'POST',
			'/rider/location',
		],
		['rider.offers', (a) => a.rider.offers(), 'GET', '/rider/offers'],
		['rider.activeJob', (a) => a.rider.activeJob(), 'GET', '/rider/jobs/active'],
		['rider.job', (a) => a.rider.job(id), 'GET', `/rider/jobs/${id}`],
		['rider.history', (a) => a.rider.history(), 'GET', '/rider/jobs'],
		['rider.earnings', (a) => a.rider.earnings(), 'GET', '/rider/earnings'],
		[
			'deliveries.accept',
			(a) => a.deliveries.accept(id, 'accept-key-0000000001'),
			'POST',
			`/deliveries/${id}/accept`,
		],
		[
			'deliveries.decline',
			(a) => a.deliveries.decline(id, 'TOO_FAR'),
			'POST',
			`/deliveries/${id}/decline`,
		],
		[
			'deliveries.decline (no reason)',
			(a) => a.deliveries.decline(id),
			'POST',
			`/deliveries/${id}/decline`,
		],
		[
			'deliveries.drop',
			(a) => a.deliveries.drop(id, 'EMERGENCY'),
			'POST',
			`/deliveries/${id}/drop`,
		],
		[
			'deliveries.arrivedPickup',
			(a) => a.deliveries.arrivedPickup(id, at),
			'POST',
			`/deliveries/${id}/arrived-pickup`,
		],
		[
			'deliveries.pickup',
			(a) => a.deliveries.pickup(id, { code: '1234', photoFileId: id, ...at }),
			'POST',
			`/deliveries/${id}/pickup`,
		],
		[
			'deliveries.arrivedDrop',
			(a) => a.deliveries.arrivedDrop(id, at),
			'POST',
			`/deliveries/${id}/arrived-drop`,
		],
		[
			'deliveries.deliver',
			(a) => a.deliveries.deliver(id, { code: '1234', photoFileId: id, ...at }),
			'POST',
			`/deliveries/${id}/deliver`,
		],
		[
			'deliveries.fail',
			(a) => a.deliveries.fail(id, { reasonCode: 'BUYER_REFUSED' }),
			'POST',
			`/deliveries/${id}/fail`,
		],
		[
			'deliveries.returned',
			(a) => a.deliveries.returned(id, { code: '1234', ...at }),
			'POST',
			`/deliveries/${id}/returned`,
		],
		[
			'deliveries.callLog',
			(a) => a.deliveries.callLog(id, 'BUYER'),
			'POST',
			`/deliveries/${id}/call-log`,
		],
	];
	it.each(cases)('%s', async (_n, call, method, path) => {
		const fetchMock = vi.fn().mockResolvedValue(json(204, null));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await call(api);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe(`http://x/v1${path}`);
		expect(init.method).toBe(method);
	});

	it('accept sends the Idempotency-Key; bad codes and bad keys never reach the network', () => {
		const fetchMock = vi.fn();
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect(() => api.deliveries.accept(id, 'short')).toThrow();
		expect(() => api.deliveries.pickup(id, { code: '12', photoFileId: id, ...at })).toThrow();
		expect(() => api.shopOrders.requestRider(id, { sizeClass: 'M', bumpPaisa: -1 })).toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('api client: every M5 money & after-sales call uses the right method and path', () => {
	const id = '01a1dd00-0000-7000-8000-000000000009';
	const cases: [
		string,
		(api: ReturnType<typeof createApiClient>) => Promise<unknown>,
		string,
		string,
	][] = [
		['money.overview', (a) => a.money.overview(), 'GET', '/shop/money'],
		['me.deleteAccount', (a) => a.me.deleteAccount('my-password'), 'POST', '/me/delete'],
		['orders.chat', (a) => a.orders.chat(id), 'GET', `/orders/${id}/messages`],
		[
			'orders.sendChat',
			(a) => a.orders.sendChat(id, { message: 'hi' }),
			'POST',
			`/orders/${id}/messages`,
		],
		['shopOrders.chat', (a) => a.shopOrders.chat(id), 'GET', `/shop/orders/${id}/messages`],
		[
			'orders.reportChat',
			(a) => a.orders.reportChat(id, id, { reason: 'SPAM' }),
			'POST',
			`/orders/${id}/messages/${id}/report`,
		],
		[
			'shopOrders.reportChat',
			(a) => a.shopOrders.reportChat(id, id, { reason: 'ABUSE' }),
			'POST',
			`/shop/orders/${id}/messages/${id}/report`,
		],
		[
			'shopOrders.sendChat',
			(a) => a.shopOrders.sendChat(id, { message: 'hi' }),
			'POST',
			`/shop/orders/${id}/messages`,
		],
		['money.bill', (a) => a.money.bill(id), 'GET', `/shop/bills/${id}`],
		[
			'money.payBill',
			(a) => a.money.payBill(id, { method: 'EASYPAISA', referenceNo: 'EP1234' }),
			'POST',
			`/shop/bills/${id}/pay`,
		],
		[
			'money.riderCashReturned',
			(a) => a.money.riderCashReturned(id),
			'POST',
			`/shop/orders/${id}/rider-cash`,
		],
		['afterSales.get', (a) => a.afterSales.get(id), 'GET', `/orders/${id}/after-sales`],
		[
			'afterSales.review',
			(a) => a.afterSales.review(id, { shop: { stars: 5 } }),
			'POST',
			`/orders/${id}/reviews`,
		],
		[
			'afterSales.complain',
			(a) => a.afterSales.complain(id, { category: 'DAMAGED', message: 'Broken bottle' }),
			'POST',
			`/orders/${id}/tickets`,
		],
		['afterSales.ticket', (a) => a.afterSales.ticket(id), 'GET', `/tickets/${id}`],
		['afterSales.reply', (a) => a.afterSales.reply(id, 'hello'), 'POST', `/tickets/${id}/messages`],
		[
			'afterSales.reply (photo)',
			(a) => a.afterSales.reply(id, 'see photo', id),
			'POST',
			`/tickets/${id}/messages`,
		],
		['afterSales.shopReviews', (a) => a.afterSales.shopReviews(id), 'GET', `/shops/${id}/reviews`],
		['afterSales.shopTickets', (a) => a.afterSales.shopTickets(), 'GET', '/shop/tickets'],
		['afterSales.shopTicket', (a) => a.afterSales.shopTicket(id), 'GET', `/shop/tickets/${id}`],
		[
			'afterSales.shopReply',
			(a) => a.afterSales.shopReply(id, 'sorry'),
			'POST',
			`/shop/tickets/${id}/messages`,
		],
	];
	it.each(cases)('%s', async (_n, call, method, path) => {
		const fetchMock = vi.fn().mockResolvedValue(json(204, null));
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		await call(api);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(String(url)).toBe(`http://x/v1${path}`);
		expect(init.method).toBe(method);
	});
	it('a 6-star rating never reaches the network', () => {
		const fetchMock = vi.fn();
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(tokens(1)),
			fetch: fetchMock,
		});
		expect(() => api.afterSales.review(id, { shop: { stars: 6 } })).toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
