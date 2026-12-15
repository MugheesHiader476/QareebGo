'use server';
/**
 * Staff actions for riders and deliveries (task 4.8) and delivery prices (task 4.4). The API
 * checks every permission again (orders.manage, users.suspend, settings.manage) and writes the
 * audit log; these only shape the form data.
 */
import { revalidatePath } from 'next/cache';
import { type ActionResult, staffWrite } from '@/lib/auth';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
/** Rupees typed by staff → paisa (whole rupees only). */
const paisa = (form: FormData, key: string) => Math.round(Number(text(form, key) || '0') * 100);

export async function assignRiderAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const deliveryId = form.get('deliveryId');
	const riderId = form.get('riderId');
	const orderId = text(form, 'orderId');
	if (!isId(deliveryId) || !isId(riderId)) return { error: 'Choose a rider.' };
	const reason = text(form, 'reason');
	if (reason.length < 3) return { error: 'Write why you assign this rider.' };
	const r = await staffWrite(`/admin/deliveries/${deliveryId}/assign`, 'POST', { riderId, reason });
	revalidatePath(`/orders/${orderId}`);
	return r.error
		? { error: r.error }
		: { ok: true, message: 'Rider assigned. Shop and buyer are told.' };
}

export async function redispatchAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const deliveryId = form.get('deliveryId');
	const orderId = text(form, 'orderId');
	if (!isId(deliveryId)) return { error: 'Unknown job.' };
	const reason = text(form, 'reason');
	if (reason.length < 3) return { error: 'Write why (kept in the history).' };
	const r = await staffWrite(`/admin/deliveries/${deliveryId}/redispatch`, 'POST', {
		reason,
		bumpPaisa: paisa(form, 'bumpRupees'),
	});
	revalidatePath(`/orders/${orderId}`);
	return r.error ? { error: r.error } : { ok: true, message: 'Searching for a new rider.' };
}

export async function updateRiderAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('riderId');
	if (!isId(id)) return { error: 'Unknown rider.' };
	const reason = text(form, 'reason');
	if (reason.length < 3) return { error: 'Write the reason (kept in the audit log).' };
	const status = text(form, 'status');
	const trustTier = text(form, 'trustTier');
	const r = await staffWrite(`/admin/riders/${id}`, 'PATCH', {
		reason,
		...(status ? { status } : {}),
		...(trustTier ? { trustTier } : {}),
	});
	revalidatePath(`/deliveries/riders/${id}`);
	revalidatePath('/deliveries');
	return r.error ? { error: r.error } : { ok: true, message: 'Saved.' };
}

/** Staff confirm a rider gave the cash they collected to the shop (dispute help, ADM-003). */
export async function cashHandoverAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const deliveryId = form.get('deliveryId');
	const orderId = text(form, 'orderId');
	if (!isId(deliveryId)) return { error: 'Unknown job.' };
	if (form.get('confirm') !== 'on')
		return { error: 'Tick the box once you have checked with the shop.' };
	const r = await staffWrite(`/admin/deliveries/${deliveryId}/cash-handover`, 'POST');
	revalidatePath(`/orders/${orderId}`);
	return r.error
		? { error: r.error }
		: { ok: true, message: 'Recorded: the shop has the cash. The rider’s cash held went down.' };
}

export async function strikeAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const id = form.get('riderId');
	if (!isId(id)) return { error: 'Unknown rider.' };
	const note = text(form, 'note');
	const r = await staffWrite(`/admin/riders/${id}/strikes`, 'POST', {
		reason: 'ADMIN',
		...(note ? { note } : {}),
	});
	revalidatePath(`/deliveries/riders/${id}`);
	return r.error
		? { error: r.error }
		: { ok: true, message: 'Strike recorded. 3 in 7 days suspends.' };
}

function ruleFrom(form: FormData) {
	return {
		vehicleClass: text(form, 'vehicleClass'),
		basePaisa: paisa(form, 'baseRupees'),
		perKmPaisa: paisa(form, 'perKmRupees'),
		minPaisa: paisa(form, 'minRupees'),
		freeKm: Number(text(form, 'freeKm') || '0'),
		platformCutBps: Math.round(Number(text(form, 'platformCutPercent') || '0') * 100),
		nightSurchargeBps: Math.round(Number(text(form, 'nightPercent') || '0') * 100),
	};
}

export async function saveFeeRuleAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const districtId = form.get('districtId');
	if (!isId(districtId)) return { error: 'Choose a district.' };
	const r = await staffWrite('/admin/fee-rules', 'POST', { districtId, ...ruleFrom(form) });
	revalidatePath('/deliveries/pricing');
	return r.error
		? { error: r.error }
		: { ok: true, message: 'New prices saved. New quotes use them now; old orders keep theirs.' };
}

export async function previewFeeAction(_p: ActionResult, form: FormData): Promise<ActionResult> {
	const r = await staffWrite<{
		feePaisa: number;
		platformCutPaisa: number;
		riderFeePaisa: number;
		roadKm: number;
	}>('/admin/fee-rules/preview', 'POST', {
		...ruleFrom(form),
		distanceKm: Number(text(form, 'distanceKm') || '0'),
		night: form.get('night') === 'on',
	});
	if (r.error || !r.data) return { error: r.error ?? 'Could not calculate.' };
	const rs = (p: number) => `Rs ${(p / 100).toLocaleString('en-PK')}`;
	return {
		ok: true,
		message: `${r.data.roadKm} km → buyer pays ${rs(r.data.feePaisa)} · QareebGo ${rs(r.data.platformCutPaisa)} · rider ${rs(r.data.riderFeePaisa)}`,
	};
}
