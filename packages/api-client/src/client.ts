/**
 * QareebGo API client for the Android app (docs/plan/06).
 *
 *  - Request bodies are validated with the shared Zod contracts BEFORE sending, and responses
 *    are validated AFTER receiving — the app and server can never silently disagree.
 *  - Sends `X-App-Version` so the server can demand an update (426 UPGRADE_REQUIRED).
 *  - On 401 it refreshes the token ONCE (shared by concurrent requests) and retries;
 *    if refresh fails, `onSessionEnded` is called so the app shows the login screen.
 */
import {
	addressList,
	addressView,
	authTokens,
	createAddressBody,
	districtList,
	geoResolveResponse,
	meResponse,
	otpRequestBody,
	otpRequestResponse,
	otpVerifyBody,
	otpVerifyResponse,
	updateAddressBody,
	updateDeviceBody,
	updateMeBody,
	type AddressView,
	type AuthTokens,
	type CreateAddressBody,
	type DistrictView,
	type GeoResolveResponse,
	type MeResponse,
	type OtpRequestBody,
	type OtpRequestResponse,
	type OtpVerifyBody,
	type OtpVerifyResponse,
	type UpdateAddressBody,
	type UpdateDeviceBody,
	type UpdateMeBody,
} from '@qareebgo/shared';
import type { z } from 'zod';

export class ApiError extends Error {
	override name = 'ApiError';
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details?: unknown,
		readonly requestId?: string,
	) {
		super(message);
	}
	/** True for "no internet / server unreachable" — show the offline message, offer retry. */
	get isNetwork(): boolean {
		return this.code === 'NETWORK_ERROR';
	}
}

export type TokenStore = {
	get(): Promise<AuthTokens | null>;
	set(tokens: AuthTokens): Promise<void>;
	clear(): Promise<void>;
};

export type ApiClientOptions = {
	baseUrl: string;
	tokens: TokenStore;
	appVersion?: string;
	/** Called after the session ends (refresh refused, logout elsewhere, account blocked). */
	onSessionEnded?: (reason: string) => void;
	/** For tests. */
	fetch?: typeof fetch;
	timeoutMs?: number;
};

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type RequestOptions<R extends z.ZodType | undefined> = {
	auth?: boolean;
	body?: unknown;
	query?: Record<string, string | number | undefined>;
	response?: R;
};

export function createApiClient(options: ApiClientOptions) {
	const doFetch = options.fetch ?? fetch;
	const base = options.baseUrl.replace(/\/$/, '');
	let refreshing: Promise<AuthTokens | null> | null = null;

	async function raw(
		method: Method,
		path: string,
		body: unknown,
		token?: string,
		query?: RequestOptions<undefined>['query'],
	) {
		const url = new URL(`${base}${path}`);
		for (const [k, v] of Object.entries(query ?? {}))
			if (v !== undefined) url.searchParams.set(k, String(v));
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
		try {
			return await doFetch(url.toString(), {
				method,
				headers: {
					Accept: 'application/json',
					...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
					...(token ? { Authorization: `Bearer ${token}` } : {}),
					...(options.appVersion ? { 'X-App-Version': options.appVersion } : {}),
				},
				body: body !== undefined ? JSON.stringify(body) : undefined,
				signal: controller.signal,
			});
		} catch {
			throw new ApiError(0, 'NETWORK_ERROR', 'No internet connection. Please check and try again.');
		} finally {
			clearTimeout(timer);
		}
	}

	async function toError(res: Response): Promise<ApiError> {
		const data = (await res.json().catch(() => null)) as {
			error?: { code: string; message: string; details?: unknown; requestId?: string };
		} | null;
		return new ApiError(
			res.status,
			data?.error?.code ?? `HTTP_${res.status}`,
			data?.error?.message ?? 'Something went wrong. Please try again.',
			data?.error?.details,
			data?.error?.requestId,
		);
	}

	/** One refresh at a time; concurrent 401s wait for the same refresh. */
	function refreshTokens(): Promise<AuthTokens | null> {
		refreshing ??= (async () => {
			try {
				const current = await options.tokens.get();
				if (!current) return null;
				const res = await raw('POST', '/auth/refresh', { refreshToken: current.refreshToken });
				if (!res.ok) {
					const error = await toError(res);
					if (error.isNetwork) throw error;
					await options.tokens.clear();
					options.onSessionEnded?.(error.code);
					return null;
				}
				const next = authTokens.parse(await res.json());
				await options.tokens.set(next);
				return next;
			} finally {
				refreshing = null;
			}
		})();
		return refreshing;
	}

	async function request<R extends z.ZodType | undefined = undefined>(
		method: Method,
		path: string,
		opts: RequestOptions<R> = {},
	): Promise<R extends z.ZodType ? z.output<R> : void> {
		const auth = opts.auth ?? true;
		let token = auth ? (await options.tokens.get())?.accessToken : undefined;
		if (auth && !token) {
			options.onSessionEnded?.('NO_SESSION');
			throw new ApiError(401, 'UNAUTHORIZED', 'Please log in.');
		}
		let res = await raw(method, path, opts.body, token, opts.query);
		if (auth && res.status === 401) {
			const next = await refreshTokens();
			if (!next) throw new ApiError(401, 'UNAUTHORIZED', 'Please log in again.');
			token = next.accessToken;
			res = await raw(method, path, opts.body, token, opts.query);
		}
		if (!res.ok) {
			const error = await toError(res);
			if (error.code === 'ACCOUNT_BLOCKED' || error.code === 'SESSION_REVOKED') {
				await options.tokens.clear();
				options.onSessionEnded?.(error.code);
			}
			throw error;
		}
		if (res.status === 204 || !opts.response) return undefined as never;
		const parsed = opts.response.safeParse(await res.json());
		if (!parsed.success) {
			throw new ApiError(
				res.status,
				'CONTRACT_MISMATCH',
				'Unexpected reply from the server. Please update the app.',
			);
		}
		return parsed.data as never;
	}

	return {
		request,
		refreshTokens,

		auth: {
			requestOtp: (body: OtpRequestBody): Promise<OtpRequestResponse> =>
				request('POST', '/auth/otp/request', {
					auth: false,
					body: otpRequestBody.parse(body),
					response: otpRequestResponse,
				}),

			/** Verifies the code and stores the new tokens. */
			async verifyOtp(body: OtpVerifyBody): Promise<OtpVerifyResponse> {
				const result = await request('POST', '/auth/otp/verify', {
					auth: false,
					body: otpVerifyBody.parse(body),
					response: otpVerifyResponse,
				});
				await options.tokens.set(result.tokens);
				return result;
			},

			async logout(): Promise<void> {
				await request('POST', '/auth/logout').catch(() => undefined);
				await options.tokens.clear();
			},
		},

		me: {
			get: (): Promise<MeResponse> => request('GET', '/me', { response: meResponse }),
			update: (body: UpdateMeBody): Promise<MeResponse> =>
				request('PATCH', '/me', { body: updateMeBody.parse(body), response: meResponse }),
			updateDevice: (body: UpdateDeviceBody): Promise<void> =>
				request('PUT', '/me/device', { body: updateDeviceBody.parse(body) }),
		},

		geo: {
			districts: async (): Promise<DistrictView[]> =>
				(await request('GET', '/districts', { auth: false, response: districtList })).items,
			resolve: (lat: number, lng: number): Promise<GeoResolveResponse> =>
				request('GET', '/geo/resolve', {
					auth: false,
					query: { lat, lng },
					response: geoResolveResponse,
				}),
		},

		addresses: {
			list: async (): Promise<AddressView[]> =>
				(await request('GET', '/me/addresses', { response: addressList })).items,
			create: (body: CreateAddressBody): Promise<AddressView> =>
				request('POST', '/me/addresses', {
					body: createAddressBody.parse(body),
					response: addressView,
				}),
			update: (id: string, body: UpdateAddressBody): Promise<AddressView> =>
				request('PATCH', `/me/addresses/${encodeURIComponent(id)}`, {
					body: updateAddressBody.parse(body),
					response: addressView,
				}),
			remove: (id: string): Promise<void> =>
				request('DELETE', `/me/addresses/${encodeURIComponent(id)}`),
		},
	};
}

export type ApiClient = ReturnType<typeof createApiClient>;
