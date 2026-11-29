'use server';
/** Staff decisions on chat reports and chat locks (the API checks tickets.manage and audits). */
import { revalidatePath } from 'next/cache';
import { staffWrite } from '@/lib/auth';

const UUID = /^[0-9a-f-]{36}$/i;

export async function resolveChatReportAction(form: FormData): Promise<void> {
	const id = String(form.get('id') ?? '');
	const action = form.get('action') === 'LOCK_CHAT' ? 'LOCK_CHAT' : 'DISMISS';
	if (!UUID.test(id)) return;
	await staffWrite(`/admin/chat-reports/${id}/resolve`, 'POST', { action });
	revalidatePath('/support/chat-reports');
}

export async function setChatLockAction(form: FormData): Promise<void> {
	const orderId = String(form.get('orderId') ?? '');
	if (!UUID.test(orderId)) return;
	await staffWrite(`/admin/orders/${orderId}/chat-lock`, 'POST', {
		locked: form.get('locked') === 'true',
	});
	revalidatePath(`/orders/${orderId}/chat`);
}
