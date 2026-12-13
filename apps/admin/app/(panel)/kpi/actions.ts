'use server';
/**
 * Staff actions on the pilot numbers page (D-097, D-095). The API checks orders.manage again and
 * writes the audit log; these only shape the form data.
 */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

export async function refreshKpiAction(_p: ActionResult): Promise<ActionResult> {
	const r = await staffWrite<{ daysRebuilt: number }>('/admin/kpi/refresh', 'POST');
	revalidatePath('/kpi');
	return r.error ? { error: r.error } : { ok: true, message: 'Today and yesterday rebuilt.' };
}

export async function autoAcceptOffAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const shopId = form.get('shopId');
	if (!isId(shopId)) return { error: 'Unknown shop.' };
	const reason = String(form.get('reason') ?? '').trim();
	if (reason.length < 5) return { error: 'Write why (at least 5 letters, kept in the audit log).' };
	const r = await staffWrite(`/admin/shops/${shopId}/auto-accept/off`, 'POST', { reason });
	revalidatePath('/kpi');
	return r.error
		? { error: r.error }
		: { ok: true, message: 'Auto-accept is off. The shop owner is told.' };
}
