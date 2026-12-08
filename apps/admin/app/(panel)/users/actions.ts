'use server';
/**
 * Staff account help (D-089). The API checks the permission again (users.login_reset /
 * users.suspend), checks that the identity check fits the account and writes the audit log.
 */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export type ResetCodeResult = ActionResult & { code?: string; expiresAt?: string };

export async function issueResetCodeAction(
	_p: ResetCodeResult,
	form: FormData,
): Promise<ResetCodeResult> {
	const userId = form.get('userId');
	if (!isId(userId)) return { error: 'Unknown account.' };
	const identityCheck = text(form, 'identityCheck');
	const note = text(form, 'note');
	if (!identityCheck) return { error: 'Choose how you checked who the caller is.' };
	if (note.length < 10) return { error: 'Write what you checked (at least 10 characters).' };
	if (form.get('confirm') !== 'yes')
		return { error: 'Confirm that you checked the person’s identity yourself.' };
	const r = await staffWrite<{ code: string; expiresAt: string }>(
		`/admin/users/${userId}/reset-code`,
		'POST',
		{ identityCheck, note },
	);
	return r.error || !r.data
		? { error: r.error ?? 'Could not make a code.' }
		: { ok: true, ...r.data };
}

export async function setUserStatusAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const userId = form.get('userId');
	if (!isId(userId)) return { error: 'Unknown account.' };
	const status = text(form, 'status');
	const reason = text(form, 'reason');
	if (!['ACTIVE', 'SUSPENDED', 'BANNED'].includes(status)) return { error: 'Choose a status.' };
	if (reason.length < 5) return { error: 'Write the reason (kept in the audit log).' };
	const r = await staffWrite(`/admin/users/${userId}/status`, 'POST', { status, reason });
	revalidatePath('/users');
	return r.error
		? { error: r.error }
		: { ok: true, message: `Saved. ${status === 'ACTIVE' ? '' : 'Every phone was logged out.'}` };
}
