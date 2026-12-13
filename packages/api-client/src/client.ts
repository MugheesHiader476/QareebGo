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
	chatMessageBody,
	chatReportBody,
	type ChatReportBody,
	chatView,
	type ChatMessageBody,
	type ChatView,
	deleteAccountBody,
	billStatementView,
	openTicketBody,
	orderAfterSalesView,
	payBillBody,
	reviewBody,
	shopBillView,
	shopMoneyView,
	shopReviewsPage,
	ticketMessageBody,
	ticketPage,
	ticketView,
	type OpenTicketBody,
	type PayBillBody,
	type ReviewBody,
	activeJobResponse,
	arrivedBody,
	attachRiderDocumentBody,
	availabilityBody,
	callLogBody,
	createRiderBody,
	declineBody,
	deliverBody,
	dropJobBody,
	locationBody,
	locationResponse,
	myRiderResponse,
	pickupBody,
	requestRiderBody,
	retryDispatchBody,
	returnedBody,
	riderEarningsView,
	riderFailBody,
	riderJobHistoryPage,
	riderJobView,
	riderOffersResponse,
	updateRiderOnboardingBody,
	type AttachRiderDocumentBody,
	type CreateRiderBody,
	type DeliverBody,
	type LocationBody,
	type MyRiderResponse,
	type RequestRiderBody,
	type RiderJobView,
	type UpdateRiderOnboardingBody,
	ackBody,
	acceptOrderBody,
	buyerCancelBody,
	deliveredBody,
	failedBody,
	homeResponse,
	IDEMPOTENCY_HEADER,
	idempotencyKeySchema,
	notificationPage,
	testRingResponse,
	orderListPage,
	shopAgainView,
	type ShopAgainView,
	orderView,
	placeOrderBody,
	productDetail,
	productListPage,
	quoteBody,
	quoteResponse,
	rejectOrderBody,
	searchSuggestResponse,
	shopCancelBody,
	shopDetail,
	shopListPage,
	shopOrderPage,
	shopOrderView,
	shopSettingsBody,
	type HomeResponse,
	type OrderView,
	type PlaceOrderBody,
	type ProductDetail,
	type ProductListQuery,
	type QuoteBody,
	type QuoteResponse,
	type SearchSuggestResponse,
	type ShopDetail,
	type ShopOrderView,
	type ShopSettingsBody,
	attachDocumentBody,
	bulkStockBody,
	bulkStockResponse,
	categoryTreeResponse,
	createProductBody,
	createShopBody,
	fileView,
	masterProductPage,
	myShopResponse,
	productView,
	shopProductPage,
	suggestCategoryBody,
	suggestCategoryResponse,
	updateOnboardingBody,
	updateProductBody,
	uploadUrlBody,
	uploadUrlResponse,
	type AttachDocumentBody,
	type CategoryTreeResponse,
	type CreateProductBody,
	type CreateShopBody,
	type FileView,
	type MasterProductView,
	type MyShopResponse,
	type ProductView,
	type SuggestCategoryBody,
	type SuggestCategoryResponse,
	type UpdateOnboardingBody,
	type UpdateProductBody,
	type UploadUrlBody,
	type UploadUrlResponse,
	addressList,
	addressView,
	authTokens,
	createAddressBody,
	districtList,
	geoResolveResponse,
	meResponse,
	authResponse,
	changePasswordBody,
	loginBody,
	recoveryCodeResponse,
	registerBody,
	resetPasswordBody,
	updateAddressBody,
	updateDeviceBody,
	updateMeBody,
	type AddressView,
	type AuthTokens,
	type CreateAddressBody,
	type DistrictView,
	type GeoResolveResponse,
	type MeResponse,
	type AuthResponse,
	type ChangePasswordBody,
	type LoginBody,
	type RecoveryCodeResponse,
	type RegisterBody,
	type ResetPasswordBody,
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
	/** Extra request headers, e.g. Idempotency-Key. */
	headers?: Record<string, string>;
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
		extraHeaders?: Record<string, string>,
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
					...extraHeaders,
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
		let res = await raw(method, path, opts.body, token, opts.query, opts.headers);
		// A device HTTP cache can turn a GET into a conditional request and hand back an empty 304.
		// Ask once more with `no-cache` (the cache must not answer or add If-None-Match).
		if (res.status === 304 && method === 'GET')
			res = await raw(method, path, opts.body, token, opts.query, {
				...opts.headers,
				'Cache-Control': 'no-cache',
				Pragma: 'no-cache',
			});
		if (auth && res.status === 401) {
			const next = await refreshTokens();
			if (!next) throw new ApiError(401, 'UNAUTHORIZED', 'Please log in again.');
			token = next.accessToken;
			res = await raw(method, path, opts.body, token, opts.query, opts.headers);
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
			/** New account (phone + password + type). Stores the tokens; show `recoveryCode` once. */
			async register(body: RegisterBody): Promise<AuthResponse> {
				const result = await request('POST', '/auth/register', {
					auth: false,
					body: registerBody.parse(body),
					response: authResponse,
				});
				await options.tokens.set(result.tokens);
				return result;
			},

			/** Phone + password. Stores the tokens. */
			async login(body: LoginBody): Promise<AuthResponse> {
				const result = await request('POST', '/auth/login', {
					auth: false,
					body: loginBody.parse(body),
					response: authResponse,
				});
				await options.tokens.set(result.tokens);
				return result;
			},

			/** Forgot password: recovery code or staff reset code. Stores the tokens; show the new `recoveryCode`. */
			async resetPassword(body: ResetPasswordBody): Promise<AuthResponse> {
				const result = await request('POST', '/auth/password/reset', {
					auth: false,
					body: resetPasswordBody.parse(body),
					response: authResponse,
				});
				await options.tokens.set(result.tokens);
				return result;
			},

			/** Signed in: change (or, for an SMS-era account, set) the password. */
			changePassword: (body: ChangePasswordBody): Promise<Partial<RecoveryCodeResponse>> =>
				request('POST', '/auth/password', {
					body: changePasswordBody.parse(body),
					response: recoveryCodeResponse.partial(),
				}),

			/** Signed in + password: a new recovery code (the old one stops working). */
			newRecoveryCode: (password: string): Promise<RecoveryCodeResponse> =>
				request('POST', '/auth/recovery-code', {
					body: { password },
					response: recoveryCodeResponse,
				}),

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
			/** Play-required in-app account deletion (the user typed DELETE and their password — R-01). */
			deleteAccount: (password: string): Promise<void> =>
				request('POST', '/me/delete', {
					body: deleteAccountBody.parse({ confirm: 'DELETE', password }),
				}),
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

		/** Photos: get a link → PUT the bytes to storage → complete → poll until READY. */
		files: {
			uploadUrl: (body: UploadUrlBody): Promise<UploadUrlResponse> =>
				request('POST', '/files/upload-url', {
					body: uploadUrlBody.parse(body),
					response: uploadUrlResponse,
				}),
			complete: (id: string): Promise<FileView> =>
				request('POST', `/files/${encodeURIComponent(id)}/complete`, { response: fileView }),
			get: (id: string): Promise<FileView> =>
				request('GET', `/files/${encodeURIComponent(id)}`, { response: fileView }),
		},

		catalog: {
			categories: (districtId?: string): Promise<CategoryTreeResponse> =>
				request('GET', '/categories', {
					auth: false,
					query: districtId ? { districtId } : undefined,
					response: categoryTreeResponse,
				}),
			masterProducts: async (query: {
				q?: string;
				barcode?: string;
				categoryId?: string;
				limit?: number;
			}): Promise<MasterProductView[]> =>
				(await request('GET', '/catalog/master-products', { query, response: masterProductPage }))
					.items,
			suggestCategory: (body: SuggestCategoryBody): Promise<SuggestCategoryResponse> =>
				request('POST', '/catalog/suggest-category', {
					body: suggestCategoryBody.parse(body),
					response: suggestCategoryResponse,
				}),
		},

		/** "Open your shop" and my shop's status. */
		shop: {
			get: (): Promise<MyShopResponse> => request('GET', '/shop', { response: myShopResponse }),
			start: (body: CreateShopBody): Promise<MyShopResponse> =>
				request('POST', '/shop/onboarding', {
					body: createShopBody.parse(body),
					response: myShopResponse,
				}),
			update: (body: UpdateOnboardingBody): Promise<MyShopResponse> =>
				request('PATCH', '/shop/onboarding', {
					body: updateOnboardingBody.parse(body),
					response: myShopResponse,
				}),
			attachDocument: (body: AttachDocumentBody): Promise<MyShopResponse> =>
				request('PUT', '/shop/onboarding/documents', {
					body: attachDocumentBody.parse(body),
					response: myShopResponse,
				}),
			submit: (): Promise<MyShopResponse> =>
				request('POST', '/shop/onboarding/submit', { response: myShopResponse }),
			reapply: (): Promise<MyShopResponse> =>
				request('POST', '/shop/onboarding/reapply', { response: myShopResponse }),
		},

		products: {
			list: (
				query: { status?: ProductView['status']; q?: string; limit?: number; cursor?: string } = {},
			) => request('GET', '/shop/products', { query, response: shopProductPage }),
			get: (id: string): Promise<ProductView> =>
				request('GET', `/shop/products/${encodeURIComponent(id)}`, { response: productView }),
			create: (body: CreateProductBody): Promise<ProductView> =>
				request('POST', '/shop/products', {
					body: createProductBody.parse(body),
					response: productView,
				}),
			update: (id: string, body: UpdateProductBody): Promise<ProductView> =>
				request('PATCH', `/shop/products/${encodeURIComponent(id)}`, {
					body: updateProductBody.parse(body),
					response: productView,
				}),
			setStock: (items: { id: string; inStock: boolean }[]): Promise<{ updated: number }> =>
				request('POST', '/shop/products/bulk-stock', {
					body: bulkStockBody.parse({ items }),
					response: bulkStockResponse,
				}),
			archive: (id: string): Promise<void> =>
				request('DELETE', `/shop/products/${encodeURIComponent(id)}`),
		},

		/** Buyer browsing (public; needs the buyer's GPS point). */
		browse: {
			home: (lat: number, lng: number): Promise<HomeResponse> =>
				request('GET', '/home', { auth: false, query: { lat, lng }, response: homeResponse }),
			shops: (q: { lat: number; lng: number; categoryId?: string; cursor?: string }) =>
				request('GET', '/shops', { auth: false, query: q, response: shopListPage }),
			shop: (id: string, lat: number, lng: number): Promise<ShopDetail> =>
				request('GET', `/shops/${encodeURIComponent(id)}`, {
					auth: false,
					query: { lat, lng },
					response: shopDetail,
				}),
			products: (
				q: Omit<ProductListQuery, 'sort'> & {
					sort?: ProductListQuery['sort'];
					cursor?: string;
					limit?: number;
				},
			) =>
				request('GET', '/products', {
					auth: false,
					query: q as Record<string, string | number | undefined>,
					response: productListPage,
				}),
			product: (id: string, lat: number, lng: number): Promise<ProductDetail> =>
				request('GET', `/products/${encodeURIComponent(id)}`, {
					auth: false,
					query: { lat, lng },
					response: productDetail,
				}),
			suggest: (q: string, lat: number, lng: number): Promise<SearchSuggestResponse> =>
				request('GET', '/search/suggest', {
					auth: false,
					query: { q, lat, lng },
					response: searchSuggestResponse,
				}),
		},

		/** Buyer checkout and orders. */
		orders: {
			quote: (body: QuoteBody): Promise<QuoteResponse> =>
				request('POST', '/checkout/quote', {
					body: quoteBody.parse(body),
					response: quoteResponse,
				}),
			/** `idempotencyKey`: make one per checkout screen and reuse it on retries. */
			place: (body: PlaceOrderBody, idempotencyKey: string): Promise<OrderView> =>
				request('POST', '/orders', {
					body: placeOrderBody.parse(body),
					headers: { [IDEMPOTENCY_HEADER]: idempotencyKeySchema.parse(idempotencyKey) },
					response: orderView,
				}),
			list: (cursor?: string) =>
				request('GET', '/orders', { query: { cursor }, response: orderListPage }),
			get: (id: string): Promise<OrderView> =>
				request('GET', `/orders/${encodeURIComponent(id)}`, { response: orderView }),
			/** The last delivered basket, ready to put back in the basket (Home → "Shop again"). */
			shopAgain: (): Promise<ShopAgainView> =>
				request('GET', '/orders/shop-again', { response: shopAgainView }),
			/** Chat with the shop (D-084); reading marks it read. */
			chat: (id: string): Promise<ChatView> =>
				request('GET', `/orders/${encodeURIComponent(id)}/messages`, { response: chatView }),
			sendChat: (id: string, body: ChatMessageBody): Promise<ChatView> =>
				request('POST', `/orders/${encodeURIComponent(id)}/messages`, {
					body: chatMessageBody.parse(body),
					response: chatView,
				}),
			reportChat: (id: string, messageId: string, body: ChatReportBody): Promise<ChatView> =>
				request(
					'POST',
					`/orders/${encodeURIComponent(id)}/messages/${encodeURIComponent(messageId)}/report`,
					{ body: chatReportBody.parse(body), response: chatView },
				),
			cancel: (
				id: string,
				reasonCode: 'CHANGED_MIND' | 'ORDERED_BY_MISTAKE' | 'TOO_SLOW' | 'OTHER',
			): Promise<OrderView> =>
				request('POST', `/orders/${encodeURIComponent(id)}/cancel`, {
					body: buyerCancelBody.parse({ reasonCode }),
					response: orderView,
				}),
		},

		/** Shop owner: incoming orders and settings. */
		shopOrders: {
			list: (tab: 'new' | 'preparing' | 'ready' | 'out' | 'done', cursor?: string) =>
				request('GET', '/shop/orders', { query: { tab, cursor }, response: shopOrderPage }),
			get: (id: string): Promise<ShopOrderView> =>
				request('GET', `/shop/orders/${encodeURIComponent(id)}`, { response: shopOrderView }),
			/** Chat with the buyer (D-084); reading marks it read. */
			chat: (id: string): Promise<ChatView> =>
				request('GET', `/shop/orders/${encodeURIComponent(id)}/messages`, { response: chatView }),
			sendChat: (id: string, body: ChatMessageBody): Promise<ChatView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/messages`, {
					body: chatMessageBody.parse(body),
					response: chatView,
				}),
			reportChat: (id: string, messageId: string, body: ChatReportBody): Promise<ChatView> =>
				request(
					'POST',
					`/shop/orders/${encodeURIComponent(id)}/messages/${encodeURIComponent(messageId)}/report`,
					{ body: chatReportBody.parse(body), response: chatView },
				),
			accept: (id: string, prepMinutes: number): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/accept`, {
					body: acceptOrderBody.parse({ prepMinutes }),
					response: shopOrderView,
				}),
			reject: (
				id: string,
				reasonCode: 'OUT_OF_STOCK' | 'SHOP_CLOSING' | 'TOO_FAR' | 'PRICE_CHANGED' | 'OTHER',
			): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/reject`, {
					body: rejectOrderBody.parse({ reasonCode }),
					response: shopOrderView,
				}),
			ready: (id: string): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/ready`, {
					response: shopOrderView,
				}),
			cancel: (
				id: string,
				reasonCode: 'OUT_OF_STOCK' | 'SHOP_CLOSING' | 'TOO_FAR' | 'PRICE_CHANGED' | 'OTHER',
			): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/cancel`, {
					body: shopCancelBody.parse({ reasonCode }),
					response: shopOrderView,
				}),
			selfDeliver: (id: string): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/self-deliver`, {
					response: shopOrderView,
				}),
			delivered: (id: string, code: string): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/delivered`, {
					body: deliveredBody.parse({ code }),
					response: shopOrderView,
				}),
			failed: (
				id: string,
				reasonCode: 'BUYER_UNREACHABLE' | 'BUYER_REFUSED' | 'WRONG_ADDRESS' | 'OTHER',
			): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/failed`, {
					body: failedBody.parse({ reasonCode }),
					response: shopOrderView,
				}),
			returned: (id: string): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/returned`, {
					response: shopOrderView,
				}),
			settings: (body: ShopSettingsBody): Promise<MyShopResponse> =>
				request('PATCH', '/shop', { body: shopSettingsBody.parse(body), response: myShopResponse }),
			/** M4: find a rider for this order (parcel details; cash only if the rider must collect). */
			requestRider: (id: string, body: RequestRiderBody): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/request-rider`, {
					body: requestRiderBody.parse(body),
					response: shopOrderView,
				}),
			retryDispatch: (id: string, bumpPaisa = 0): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/dispatch/retry`, {
					body: retryDispatchBody.parse({ bumpPaisa }),
					response: shopOrderView,
				}),
			cancelDispatch: (id: string): Promise<ShopOrderView> =>
				request('POST', `/shop/orders/${encodeURIComponent(id)}/dispatch/cancel`, {
					response: shopOrderView,
				}),
		},

		/** Rider mode (M4): application, going online, location, offers, jobs, earnings. */
		rider: {
			me: (): Promise<MyRiderResponse> => request('GET', '/rider', { response: myRiderResponse }),
			apply: (body: CreateRiderBody): Promise<MyRiderResponse> =>
				request('POST', '/rider/onboarding', {
					body: createRiderBody.parse(body),
					response: myRiderResponse,
				}),
			update: (body: UpdateRiderOnboardingBody): Promise<MyRiderResponse> =>
				request('PATCH', '/rider/onboarding', {
					body: updateRiderOnboardingBody.parse(body),
					response: myRiderResponse,
				}),
			attachDocument: (body: AttachRiderDocumentBody): Promise<MyRiderResponse> =>
				request('PUT', '/rider/onboarding/documents', {
					body: attachRiderDocumentBody.parse(body),
					response: myRiderResponse,
				}),
			submit: (): Promise<MyRiderResponse> =>
				request('POST', '/rider/onboarding/submit', { response: myRiderResponse }),
			reapply: (): Promise<MyRiderResponse> =>
				request('POST', '/rider/onboarding/reapply', { response: myRiderResponse }),
			setOnline: (online: boolean): Promise<void> =>
				request('POST', '/rider/availability', { body: availabilityBody.parse({ online }) }),
			location: (body: LocationBody) =>
				request('POST', '/rider/location', {
					body: locationBody.parse(body),
					response: locationResponse,
				}),
			offers: () => request('GET', '/rider/offers', { response: riderOffersResponse }),
			activeJob: () => request('GET', '/rider/jobs/active', { response: activeJobResponse }),
			job: (id: string): Promise<RiderJobView> =>
				request('GET', `/rider/jobs/${encodeURIComponent(id)}`, { response: riderJobView }),
			history: (cursor?: string) =>
				request('GET', '/rider/jobs', { query: { cursor }, response: riderJobHistoryPage }),
			earnings: () => request('GET', '/rider/earnings', { response: riderEarningsView }),
		},

		/** Steps of a rider job. `accept` needs a fresh Idempotency-Key per offer tap. */
		deliveries: {
			accept: (id: string, idempotencyKey: string): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/accept`, {
					headers: { [IDEMPOTENCY_HEADER]: idempotencyKeySchema.parse(idempotencyKey) },
					response: riderJobView,
				}),
			decline: (
				id: string,
				reasonCode?: 'TOO_FAR' | 'TOO_HEAVY' | 'BUSY' | 'LOW_FEE' | 'OTHER',
			): Promise<void> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/decline`, {
					body: declineBody.parse(reasonCode ? { reasonCode } : {}),
				}),
			drop: (
				id: string,
				reasonCode: 'VEHICLE_PROBLEM' | 'EMERGENCY' | 'SHOP_NOT_READY' | 'OTHER',
			): Promise<void> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/drop`, {
					body: dropJobBody.parse({ reasonCode }),
				}),
			arrivedPickup: (id: string, at: { lat: number; lng: number }): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/arrived-pickup`, {
					body: arrivedBody.parse(at),
					response: riderJobView,
				}),
			pickup: (
				id: string,
				body: { code: string; photoFileId: string; lat: number; lng: number },
			): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/pickup`, {
					body: pickupBody.parse(body),
					response: riderJobView,
				}),
			arrivedDrop: (id: string, at: { lat: number; lng: number }): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/arrived-drop`, {
					body: arrivedBody.parse(at),
					response: riderJobView,
				}),
			deliver: (id: string, body: DeliverBody): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/deliver`, {
					body: deliverBody.parse(body),
					response: riderJobView,
				}),
			fail: (
				id: string,
				body: {
					reasonCode:
						| 'BUYER_UNREACHABLE'
						| 'BUYER_REFUSED'
						| 'WRONG_ADDRESS'
						| 'ACCIDENT'
						| 'PARCEL_DAMAGED'
						| 'OTHER';
					note?: string;
					photoFileId?: string;
					lat?: number;
					lng?: number;
				},
			): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/fail`, {
					body: riderFailBody.parse(body),
					response: riderJobView,
				}),
			returned: (
				id: string,
				body: { code: string; lat: number; lng: number },
			): Promise<RiderJobView> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/returned`, {
					body: returnedBody.parse(body),
					response: riderJobView,
				}),
			callLog: (id: string, callee: 'BUYER' | 'SHOP'): Promise<void> =>
				request('POST', `/deliveries/${encodeURIComponent(id)}/call-log`, {
					body: callLogBody.parse({ callee }),
				}),
		},

		/** Money (M5): what the shop owes QareebGo, weekly bills, paying them, rider cash back. */
		money: {
			overview: () => request('GET', '/shop/money', { response: shopMoneyView }),
			bill: (id: string) =>
				request('GET', `/shop/bills/${encodeURIComponent(id)}`, { response: billStatementView }),
			payBill: (id: string, body: PayBillBody) =>
				request('POST', `/shop/bills/${encodeURIComponent(id)}/pay`, {
					body: payBillBody.parse(body),
					response: shopBillView,
				}),
			riderCashReturned: (orderId: string): Promise<void> =>
				request('POST', `/shop/orders/${encodeURIComponent(orderId)}/rider-cash`),
		},

		/** Ratings and complaints (M5). */
		afterSales: {
			get: (orderId: string) =>
				request('GET', `/orders/${encodeURIComponent(orderId)}/after-sales`, {
					response: orderAfterSalesView,
				}),
			review: (orderId: string, body: ReviewBody) =>
				request('POST', `/orders/${encodeURIComponent(orderId)}/reviews`, {
					body: reviewBody.parse(body),
					response: orderAfterSalesView,
				}),
			complain: (orderId: string, body: OpenTicketBody) =>
				request('POST', `/orders/${encodeURIComponent(orderId)}/tickets`, {
					body: openTicketBody.parse(body),
					response: ticketView,
				}),
			ticket: (id: string) =>
				request('GET', `/tickets/${encodeURIComponent(id)}`, { response: ticketView }),
			reply: (id: string, message: string, photoFileId?: string) =>
				request('POST', `/tickets/${encodeURIComponent(id)}/messages`, {
					body: ticketMessageBody.parse({ message, ...(photoFileId ? { photoFileId } : {}) }),
					response: ticketView,
				}),
			shopReviews: (shopId: string, cursor?: string) =>
				request('GET', `/shops/${encodeURIComponent(shopId)}/reviews`, {
					auth: false,
					query: { cursor },
					response: shopReviewsPage,
				}),
			shopTickets: (cursor?: string) =>
				request('GET', '/shop/tickets', { query: { cursor }, response: ticketPage }),
			shopTicket: (id: string) =>
				request('GET', `/shop/tickets/${encodeURIComponent(id)}`, { response: ticketView }),
			shopReply: (id: string, message: string) =>
				request('POST', `/shop/tickets/${encodeURIComponent(id)}/messages`, {
					body: ticketMessageBody.parse({ message }),
					response: ticketView,
				}),
		},

		notifications: {
			list: (cursor?: string) =>
				request('GET', '/notifications', { query: { cursor }, response: notificationPage }),
			ack: (notificationId: string): Promise<void> =>
				request('POST', '/notifications/ack', { body: ackBody.parse({ notificationId }) }),
			read: (id: string): Promise<void> =>
				request('POST', `/notifications/${encodeURIComponent(id)}/read`),
			readAll: (): Promise<void> => request('POST', '/notifications/read-all'),
			testRing: () => request('POST', '/notifications/test-ring', { response: testRingResponse }),
		},
	};
}

export type ApiClient = ReturnType<typeof createApiClient>;
