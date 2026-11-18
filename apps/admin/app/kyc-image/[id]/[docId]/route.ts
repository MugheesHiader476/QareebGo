/**
 * Streams one watermarked KYC photo from the API to a logged-in reviewer. The browser never gets
 * a storage link; the API watermarks the image and audit-logs every view (D-048).
 */
import { cookies } from 'next/headers';
import { readSession, SESSION_COOKIE } from '@/lib/session';

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function GET(_req: Request, ctx: RouteContext<'/kyc-image/[id]/[docId]'>) {
	const { id, docId } = await ctx.params;
	if (!isId(id) || !isId(docId)) return new Response('Not found', { status: 404 });
	const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
	if (!session) return new Response('Please log in', { status: 401 });
	const base = (process.env.API_BASE_URL ?? '').replace(/\/$/, '');
	const res = await fetch(`${base}/admin/verifications/${id}/documents/${docId}/image`, {
		headers: { Authorization: `Bearer ${session.accessToken}` },
		cache: 'no-store',
	});
	if (!res.ok)
		return new Response('Photo not available', { status: res.status === 403 ? 403 : 404 });
	return new Response(res.body, {
		headers: {
			'Content-Type': 'image/jpeg',
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
		},
	});
}
