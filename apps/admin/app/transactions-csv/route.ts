/** Transactions as CSV for logged-in staff (the API checks finance permission and filters). */
import { cookies } from 'next/headers';
import { readSession, SESSION_COOKIE } from '@/lib/session';

const KEEP = ['from', 'to', 'kind', 'shopId'] as const;
const VALID: Record<(typeof KEEP)[number], RegExp> = {
	from: /^\d{4}-\d{2}-\d{2}$/,
	to: /^\d{4}-\d{2}-\d{2}$/,
	kind: /^[A-Z_]{3,40}$/,
	shopId: /^[0-9a-f-]{36}$/i,
};

export async function GET(req: Request) {
	const url = new URL(req.url);
	const query = new URLSearchParams();
	for (const key of KEEP) {
		const v = url.searchParams.get(key);
		if (v && VALID[key].test(v)) query.set(key, v);
	}
	const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
	if (!session) return new Response('Please log in', { status: 401 });
	const base = (process.env.API_BASE_URL ?? '').replace(/\/$/, '');
	const res = await fetch(`${base}/admin/finance/transactions.csv?${query}`, {
		headers: { Authorization: `Bearer ${session.accessToken}` },
		cache: 'no-store',
	});
	if (!res.ok)
		return new Response('Transactions not available', { status: res.status === 403 ? 403 : 400 });
	return new Response(res.body, {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="qareebgo-transactions-${query.get('from') ?? 'start'}-to-${query.get('to') ?? 'now'}.csv"`,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
		},
	});
}
