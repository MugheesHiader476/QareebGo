'use server';
/**
 * Finance and complaint actions (M5). The API checks the permission again and writes the audit log.
 * Owner decision D-074: the owner confirms payments alone (no second approver).
 */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const paisa = (f: FormData, k: string) => Math.round(Number(text(f, k) || '0') * 100);

function after(paths: string[], r: { error?: string }, message: string): ActionResult {
	for (const p of paths) revalidatePath(p);
	return r.error ? { error: r.error } : { ok: true, message };
}

export async function confirmBillAction(_p: ActionResult, f: FormData): Promise<ActionResult> {
	const id = f.get('billId');
	if (!isId(id)) return { error: 'Unknown bill.' };
	const amountPaisa = paisa(f, 'amountRupees');
	if (amountPaisa < 1) return { error: 'Enter the amount that arrived.' };
	const note = text(f, 'note');
	return after(
		[`/finance/bills/${id}`, '/finance'],
		await staffWrite(`/admin/bills/${id}/confirm`, 'POST', {
			amountPaisa,
			...(note ? { note } : {}),
		}),
		'Payment confirmed. The shop is told.',
	);
}

export async function rejectBillPaymentAction(
	_p: ActionResult,
	f: FormData,
): Promise<ActionResult> {
	const id = f.get('billId');
	if (!isId(id)) return { error: 'Unknown bill.' };
	const reason = text(f, 'reason');
	if (reason.length < 3) return { error: 'Write why (the shop sees it).' };
	return after(
		[`/finance/bills/${id}`, '/finance'],
		await staffWrite(`/admin/bills/${id}/reject-payment`, 'POST', { reason }),
		'Sent back to the shop.',
	);
}

export async function waiveBillAction(_p: ActionResult, f: FormData): Promise<ActionResult> {
	const id = f.get('billId');
	if (!isId(id)) return { error: 'Unknown bill.' };
	const reason = text(f, 'reason');
	if (reason.length < 3) return { error: 'Write why you forgive this bill.' };
	return after(
		[`/finance/bills/${id}`, '/finance'],
		await staffWrite(`/admin/bills/${id}/waive`, 'POST', { reason }),
		'Bill forgiven (recorded as a credit).',
	);
}

export async function runReconciliationAction(_p: ActionResult): Promise<ActionResult> {
	const r = await staffWrite<{ ok: boolean }>('/admin/finance/reconciliation', 'POST');
	revalidatePath('/finance');
	if (r.error) return { error: r.error };
	return r.data?.ok
		? { ok: true, message: 'All money checks passed.' }
		: { error: 'Some checks failed — see below.' };
}

export async function generateBillsAction(_p: ActionResult): Promise<ActionResult> {
	const r = await staffWrite<{ created: number }>('/admin/finance/bills/generate', 'POST');
	revalidatePath('/finance');
	return r.error
		? { error: r.error }
		: { ok: true, message: `${r.data?.created ?? 0} new bill(s) for last week.` };
}

export async function ticketReplyAction(_p: ActionResult, f: FormData): Promise<ActionResult> {
	const id = f.get('ticketId');
	if (!isId(id)) return { error: 'Unknown complaint.' };
	const message = text(f, 'message');
	if (!message) return { error: 'Write a message.' };
	return after(
		[`/support/${id}`],
		await staffWrite(`/admin/tickets/${id}/messages`, 'POST', { message }),
		'Sent to the buyer.',
	);
}

export async function resolveTicketAction(_p: ActionResult, f: FormData): Promise<ActionResult> {
	const id = f.get('ticketId');
	if (!isId(id)) return { error: 'Unknown complaint.' };
	const resolution = text(f, 'resolution');
	if (resolution.length < 5) return { error: 'Write the decision (buyer and shop see it).' };
	return after(
		[`/support/${id}`, '/support'],
		await staffWrite(`/admin/tickets/${id}/resolve`, 'POST', {
			outcome: text(f, 'outcome') === 'REJECTED' ? 'REJECTED' : 'RESOLVED',
			resolution,
			shopCreditPaisa: paisa(f, 'creditRupees'),
			riderStrike: f.get('riderStrike') === 'on',
		}),
		'Complaint closed.',
	);
}
