/** Server-side calls to the QareebGo API. Errors come back in the API's standard shape. */
import 'server-only';

export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details?: unknown,
	) {
		super(message);
	}
}

const base = () => {
	const url = process.env.API_BASE_URL;
	if (!url) throw new Error('API_BASE_URL is not set (see apps/admin/.env.example)');
	return url.replace(/\/$/, '');
};

export async function apiFetch<T>(
	path: string,
	options: { method?: string; body?: unknown; token?: string; forwardedFor?: string } = {},
): Promise<T> {
	let res: Response;
	try {
		res = await fetch(`${base()}${path}`, {
			method: options.method ?? 'GET',
			headers: {
				Accept: 'application/json',
				...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
				...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
				...(options.forwardedFor ? { 'X-Forwarded-For': options.forwardedFor } : {}),
			},
			body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
			cache: 'no-store',
		});
	} catch {
		throw new ApiError(
			503,
			'API_UNREACHABLE',
			'The QareebGo server is not reachable. Is the API running?',
		);
	}
	if (res.status === 204) return undefined as T;
	const data = (await res.json().catch(() => null)) as {
		error?: { code: string; message: string; details?: unknown };
	} | null;
	if (!res.ok) {
		throw new ApiError(
			res.status,
			data?.error?.code ?? `HTTP_${res.status}`,
			data?.error?.message ?? 'Something went wrong.',
			data?.error?.details,
		);
	}
	return data as T;
}
