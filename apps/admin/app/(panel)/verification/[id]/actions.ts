'use server';
/** Reviewer decisions. The API checks the permission, the claim and the checklist again. */
import { checklistFor } from '@qareebgo/shared';
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

async function after(
	id: string,
	result: { error?: string },
	message: string,
): Promise<ActionResult> {
	revalidatePath(`/verification/${id}`);
	revalidatePath('/verification');
	return result.error ? { error: result.error } : { ok: true, message };
}

export async function claimAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('id');
	if (!isId(id)) return { error: 'Unknown application.' };
	return after(
		id,
		await staffWrite(`/admin/verifications/${id}/claim`, 'POST'),
		'You are now reviewing this application.',
	);
}

export async function approveAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('id');
	if (!isId(id)) return { error: 'Unknown application.' };
	const subject = form.get('subject') === 'RIDER' ? 'RIDER' : 'SHOP';
	const items = checklistFor(subject);
	const checklist = Object.fromEntries(
		items.filter((k) => form.get(k) === 'on').map((k) => [k, true]),
	);
	if (Object.keys(checklist).length !== items.length)
		return { error: 'Tick every checklist item before approving.' };
	const note = String(form.get('note') ?? '').trim();
	return after(
		id,
		await staffWrite(`/admin/verifications/${id}/approve`, 'POST', {
			checklist,
			...(note ? { note } : {}),
		}),
		subject === 'RIDER'
			? 'Approved. The rider can go online now.'
			: 'Approved. The shop is now live.',
	);
}

export async function rejectAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('id');
	if (!isId(id)) return { error: 'Unknown application.' };
	const reason = String(form.get('reason') ?? '').trim();
	if (reason.length < 5) return { error: 'Write the reason the shop owner will see.' };
	return after(
		id,
		await staffWrite(`/admin/verifications/${id}/reject`, 'POST', {
			reasonCode: form.get('reasonCode'),
			reason,
		}),
		'Rejected. They can apply again after 7 days.',
	);
}

export async function needsInfoAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('id');
	if (!isId(id)) return { error: 'Unknown application.' };
	const items = String(form.get('items') ?? '')
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length >= 3)
		.slice(0, 10);
	if (!items.length)
		return { error: 'Write at least one thing the owner must fix (one per line).' };
	const note = String(form.get('note') ?? '').trim();
	return after(
		id,
		await staffWrite(`/admin/verifications/${id}/needs-info`, 'POST', {
			items,
			...(note ? { note } : {}),
		}),
		'Sent back to the applicant to fix.',
	);
}

/** Shows the full CNIC once (the API records this in the audit log). */
export async function revealCnicAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('id');
	if (!isId(id)) return { error: 'Unknown application.' };
	const result = await staffWrite<{ cnic: string }>(
		`/admin/verifications/${id}/reveal-cnic`,
		'POST',
	);
	return result.error ? { error: result.error } : { ok: true, message: result.data?.cnic };
}
