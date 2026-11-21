/** Finance report as CSV for logged-in staff (the API checks finance permission and dates). */
import { cookies } from 'next/headers';
import { readSession, SESSION_COOKIE } from '@/lib/session';

const isDate = (v: string | null) => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(req: Request) {
	const url = new URL(req.url);
	const from = url.searchParams.get('from');
	const to = url.searchParams.get('to');
	if (!isDate(from) || !isDate(to)) return new Response('Choose dates', { status: 400 });
	const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
	if (!session) return new Response('Please log in', { status: 401 });
	const base = (process.env.API_BASE_URL ?? '').replace(/\/$/, '');
	const res = await fetch(
		`${base}/admin/finance/report.csv?${new URLSearchParams({ from: from as string, to: to as string })}`,
		{
			headers: { Authorization: `Bearer ${session.accessToken}` },
			cache: 'no-store',
		},
	);
	if (!res.ok)
		return new Response('Report not available', { status: res.status === 403 ? 403 : 400 });
	return new Response(res.body, {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="qareebgo-finance-${from}-to-${to}.csv"`,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
		},
	});
}
