'use server';
/** Staff cancel of an order (the API checks orders.manage and writes the audit log). */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

export async function cancelOrderAction(
	_prev: ActionResult,
	form: FormData,
): Promise<ActionResult> {
	const id = String(form.get('id') ?? '');
	if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'Unknown order.' };
	const note = String(form.get('note') ?? '').trim();
	if (note.length < 3)
		return { error: 'Write why you are cancelling (the shop and buyer are told).' };
	const result = await staffWrite(`/admin/orders/${id}/cancel`, 'POST', {
		reasonCode: String(form.get('reasonCode') ?? 'OTHER'),
		note,
	});
	revalidatePath(`/orders/${id}`);
	revalidatePath('/orders');
	return result.error ? { error: result.error } : { ok: true, message: 'Order cancelled.' };
}
