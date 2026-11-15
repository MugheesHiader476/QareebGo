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
	capabilities: ['buyer'],
	needsProfile: true,
	defaultAddressId: null,
};

describe('api client', () => {
	it('validates input before sending (a bad phone never reaches the network)', async () => {
		const fetchMock = vi.fn();
		const api = createApiClient({
			baseUrl: 'http://x/v1',
			tokens: memoryStore(),
			fetch: fetchMock,
		});
		expect(() => api.auth.requestOtp({ phone: '123' })).toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('normalises the phone, sends the app version, and stores tokens after login', async () => {
		const store = memoryStore();
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				json(200, {
					requestId: '01a1dd00-0000-7000-8000-0000000000aa',
					resendAfterSec: 60,
					expiresInSec: 300,
				}),
			)
			.mockResolvedValueOnce(json(200, { tokens: tokens(1), user: me, isNewUser: true }));
		const api = createApiClient({
			baseUrl: 'http://x/v1/',
			tokens: store,
			fetch: fetchMock,
			appVersion: '0.1.0',
		});

		await api.auth.requestOtp({ phone: '0300 0000001' });
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('http://x/v1/auth/otp/request');
		expect(JSON.parse(init.body as string)).toEqual({ phone: '+923000000001', purpose: 'login' });
		expect((init.headers as Record<string, string>)['X-App-Version']).toBe('0.1.0');

		const result = await api.auth.verifyOtp({
			requestId: '01a1dd00-0000-7000-8000-0000000000aa',
			code: '123456',
		});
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
							code: 'OTP_RESEND_TOO_SOON',
							message: 'Please wait 40 seconds',
							details: { retryAfterSeconds: 40 },
						},
					}),
				)
				.mockRejectedValueOnce(new TypeError('Network request failed')),
		});
		await expect(api.auth.requestOtp({ phone: '03000000001' })).rejects.toMatchObject({
			code: 'OTP_RESEND_TOO_SOON',
			details: { retryAfterSeconds: 40 },
		});
		const offline = await api.auth.requestOtp({ phone: '03000000001' }).catch((e: ApiError) => e);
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
