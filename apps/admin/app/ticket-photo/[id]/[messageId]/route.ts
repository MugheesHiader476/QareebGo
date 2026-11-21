/** Streams a watermarked complaint photo to logged-in support staff (the API audits each view). */
import { cookies } from 'next/headers';
import { readSession, SESSION_COOKIE } from '@/lib/session';

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function GET(_req: Request, ctx: RouteContext<'/ticket-photo/[id]/[messageId]'>) {
	const { id, messageId } = await ctx.params;
	if (!isId(id) || !isId(messageId)) return new Response('Not found', { status: 404 });
	const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
	if (!session) return new Response('Please log in', { status: 401 });
	const base = (process.env.API_BASE_URL ?? '').replace(/\/$/, '');
	const res = await fetch(`${base}/admin/tickets/${id}/messages/${messageId}/photo`, {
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
