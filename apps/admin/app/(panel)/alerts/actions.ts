'use server';
/** Mark a staff alert as handled (D-117). The API checks orders.manage and the district again, and audits it. */
import { revalidatePath } from 'next/cache';
import { staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

export async function resolveAlertAction(form: FormData): Promise<void> {
	const id = form.get('alertId');
	if (!isId(id)) return;
	await staffWrite(`/admin/alerts/${id}/resolve`, 'POST');
	revalidatePath('/alerts');
	revalidatePath('/', 'layout');
}
