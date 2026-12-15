'use server';
/**
 * Staff actions on one shop (audit findings API-001, ADM-002, ADM-003): pause / restore, hide a
 * review, credit or charge the shop. The API checks every permission again (users.suspend,
 * tickets.manage, finance.refunds) and writes the audit log; these only shape the form data.
 */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function setShopStatusAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('shopId');
	if (!isId(id)) return { error: 'Unknown shop.' };
	const status = text(form, 'status');
	if (status !== 'ACTIVE' && status !== 'SUSPENDED') return { error: 'Choose pause or restore.' };
	const reason = text(form, 'reason');
	if (reason.length < 5)
		return { error: 'Write the reason (at least 5 letters, kept in the audit log).' };
	const r = await staffWrite(`/admin/shops/${id}/status`, 'POST', { status, reason });
	revalidatePath(`/shops/${id}`);
	revalidatePath('/shops');
	if (r.error) return { error: r.error };
	return {
		ok: true,
		message:
			status === 'SUSPENDED'
				? 'Shop paused. Buyers no longer see it; the owner was told.'
				: 'Shop restored. Buyers can see it again; the owner was told.',
	};
}

export async function hideReviewAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('reviewId');
	const shopId = form.get('shopId');
	if (!isId(id) || !isId(shopId)) return { error: 'Unknown review.' };
	const hidden = text(form, 'hidden') === 'true';
	const r = await staffWrite(`/admin/reviews/${id}/hide`, 'POST', { hidden });
	revalidatePath(`/shops/${shopId}`);
	return r.error
		? { error: r.error }
		: { ok: true, message: hidden ? 'Review hidden from buyers.' : 'Review shown again.' };
}

export async function adjustShopAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('shopId');
	if (!isId(id)) return { error: 'Unknown shop.' };
	const direction = text(form, 'direction');
	if (direction !== 'CREDIT' && direction !== 'CHARGE')
		return { error: 'Choose credit or charge.' };
	const rupees = Number(text(form, 'rupees'));
	if (!Number.isFinite(rupees) || rupees <= 0 || !Number.isInteger(rupees))
		return { error: 'Enter whole rupees above zero.' };
	const reason = text(form, 'reason');
	if (reason.length < 5) return { error: 'Write the reason (at least 5 letters).' };
	if (form.get('confirm') !== 'on') return { error: 'Tick the box to confirm the amount.' };
	const r = await staffWrite(`/admin/shops/${id}/adjustments`, 'POST', {
		direction,
		amountPaisa: rupees * 100,
		reason,
	});
	revalidatePath(`/shops/${id}`);
	return r.error
		? { error: r.error }
		: {
				ok: true,
				message: `${direction === 'CREDIT' ? 'Credit' : 'Charge'} of Rs ${rupees.toLocaleString('en-PK')} recorded. It shows on the shop’s next bill.`,
			};
}
