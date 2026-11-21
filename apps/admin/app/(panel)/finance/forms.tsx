'use client';
/** Forms for bills, money checks and complaints (M5). */
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import {
	buttonClass,
	dangerButtonClass,
	inputClass,
	Notice,
	secondaryButtonClass,
	selectClass,
} from '@/components/ui';
import type { ActionResult } from '@/lib/auth';
import {
	confirmBillAction,
	generateBillsAction,
	rejectBillPaymentAction,
	resolveTicketAction,
	runReconciliationAction,
	ticketReplyAction,
	waiveBillAction,
} from './actions';

function Submit({ label, className = buttonClass }: { label: string; className?: string }) {
	const { pending } = useFormStatus();
	return (
		<button type="submit" disabled={pending} className={className}>
			{pending ? 'Please wait…' : label}
		</button>
	);
}

function Result({ state }: { state: ActionResult }) {
	if (state.error) return <Notice>{state.error}</Notice>;
	if (state.message) return <Notice tone="done">{state.message}</Notice>;
	return null;
}

export function BillForms({
	billId,
	amountRupees,
	submitted,
}: {
	billId: string;
	amountRupees: number;
	submitted: boolean;
}) {
	const [confirmed, confirm] = useActionState(confirmBillAction, {});
	const [rejected, reject] = useActionState(rejectBillPaymentAction, {});
	const [waived, waive] = useActionState(waiveBillAction, {});
	return (
		<div className="space-y-6">
			<form action={confirm} className="space-y-3">
				<input type="hidden" name="billId" value={billId} />
				<label className="block text-sm">
					<span className="text-ink-muted">Amount that arrived (Rs)</span>
					<input
						name="amountRupees"
						type="number"
						min={1}
						step={1}
						defaultValue={amountRupees}
						className={inputClass}
					/>
				</label>
				<input name="note" maxLength={300} className={inputClass} placeholder="Note (optional)" />
				<Submit label="Confirm payment received" />
				<Result state={confirmed} />
			</form>
			{submitted ? (
				<form action={reject} className="space-y-3 border-t border-surface-line pt-5">
					<input type="hidden" name="billId" value={billId} />
					<input
						name="reason"
						required
						minLength={3}
						maxLength={300}
						className={inputClass}
						placeholder="Why the reference does not match"
					/>
					<Submit label="Payment not found — send back" className={secondaryButtonClass} />
					<Result state={rejected} />
				</form>
			) : null}
			<form action={waive} className="space-y-3 border-t border-surface-line pt-5">
				<input type="hidden" name="billId" value={billId} />
				<input
					name="reason"
					required
					minLength={3}
					maxLength={300}
					className={inputClass}
					placeholder="Why forgive this bill"
				/>
				<Submit label="Forgive bill" className={dangerButtonClass} />
				<Result state={waived} />
			</form>
		</div>
	);
}

export function RunChecksForm() {
	const [state, action] = useActionState(runReconciliationAction, {});
	return (
		<form action={action} className="space-y-3">
			<Submit label="Run money checks now" className={secondaryButtonClass} />
			<Result state={state} />
		</form>
	);
}

export function GenerateBillsForm() {
	const [state, action] = useActionState(generateBillsAction, {});
	return (
		<form action={action} className="space-y-3">
			<Submit label="Make last week’s bills now" className={secondaryButtonClass} />
			<Result state={state} />
		</form>
	);
}

export function TicketForms({ ticketId, hasRider }: { ticketId: string; hasRider: boolean }) {
	const [replied, reply] = useActionState(ticketReplyAction, {});
	const [resolved, resolve] = useActionState(resolveTicketAction, {});
	return (
		<div className="space-y-6">
			<form action={reply} className="space-y-3">
				<input type="hidden" name="ticketId" value={ticketId} />
				<textarea
					name="message"
					rows={3}
					maxLength={1000}
					className={inputClass}
					placeholder="Message to the buyer and shop"
				/>
				<Submit label="Send message" className={secondaryButtonClass} />
				<Result state={replied} />
			</form>
			<form action={resolve} className="space-y-3 border-t border-surface-line pt-5">
				<input type="hidden" name="ticketId" value={ticketId} />
				<select name="outcome" className={selectClass} defaultValue="RESOLVED">
					<option value="RESOLVED">Resolved (buyer was helped)</option>
					<option value="REJECTED">Not upheld</option>
				</select>
				<textarea
					name="resolution"
					rows={3}
					required
					minLength={5}
					maxLength={1000}
					className={inputClass}
					placeholder="Decision — buyer and shop see this"
				/>
				<label className="block text-sm">
					<span className="text-ink-muted">
						Commission credit to the shop (Rs, optional — e.g. if the shop refunded the buyer)
					</span>
					<input
						name="creditRupees"
						type="number"
						min={0}
						step={1}
						defaultValue={0}
						className={inputClass}
					/>
				</label>
				{hasRider ? (
					<label className="flex min-h-touch items-center gap-3 text-sm">
						<input type="checkbox" name="riderStrike" className="form-checkbox size-5 rounded" />{' '}
						Give the rider a strike
					</label>
				) : null}
				<Submit label="Close complaint" />
				<Result state={resolved} />
			</form>
		</div>
	);
}
