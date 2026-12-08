'use client';
/** Reset-code and status forms for one account (D-089). */
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import {
	buttonClass,
	dangerButtonClass,
	inputClass,
	Notice,
	pkTime,
	selectClass,
} from '@/components/ui';
import type { ActionResult } from '@/lib/auth';
import { issueResetCodeAction, type ResetCodeResult, setUserStatusAction } from './actions';

function Submit({ label, className = buttonClass }: { label: string; className?: string }) {
	const { pending } = useFormStatus();
	return (
		<button type="submit" disabled={pending} className={className}>
			{pending ? 'Please wait…' : label}
		</button>
	);
}

export function ResetCodeForm({
	userId,
	kycOnFile,
	ordersCount,
	superAdmin,
}: {
	userId: string;
	kycOnFile: boolean;
	ordersCount: number;
	superAdmin: boolean;
}) {
	const [state, action] = useActionState<ResetCodeResult, FormData>(issueResetCodeAction, {});
	if (state.code)
		return (
			<div className="space-y-3">
				<p className="text-sm text-ink-muted">
					Read this code to the person on a voice call or give it in person. Never send it to a
					different number. It works once, until{' '}
					<strong>{state.expiresAt ? pkTime.format(new Date(state.expiresAt)) : ''}</strong>. Their
					phones were told that a code was made.
				</p>
				<p className="rounded-xl border-2 border-dashed border-brand-600 bg-brand-50 px-4 py-5 text-center font-mono text-3xl font-bold tracking-[0.3em] text-ink-strong">
					{state.code}
				</p>
				<p className="text-xs text-ink-muted">
					The code is not saved anywhere you can see again. Close this page when done.
				</p>
			</div>
		);
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="userId" value={userId} />
			<label className="block text-sm">
				<span className="text-ink-muted">How did you check it is really them?</span>
				<select name="identityCheck" required defaultValue="" className={selectClass}>
					<option value="" disabled>
						Choose…
					</option>
					<option value="KYC_SELFIE" disabled={!kycOnFile}>
						Live selfie + CNIC matched the approved KYC on file
						{kycOnFile ? '' : ' (no KYC on file)'}
					</option>
					<option value="ORDER_DETAILS" disabled={ordersCount === 0}>
						Answered details of their own past orders{ordersCount === 0 ? ' (no orders)' : ''}
					</option>
					<option value="OTHER" disabled={!superAdmin}>
						Other (super admin only — explain fully)
					</option>
				</select>
			</label>
			<textarea
				name="note"
				required
				minLength={10}
				maxLength={500}
				rows={3}
				className={inputClass}
				placeholder="What you checked and how (no CNIC numbers or passwords)"
			/>
			<label className="flex items-start gap-2 text-sm">
				<input type="checkbox" name="confirm" value="yes" required className="mt-1" />
				<span>
					I checked the person’s identity myself. The account owner’s phones will be told about this
					code.
				</span>
			</label>
			<Submit label="Make a one-time reset code" />
			{state.error ? <Notice>{state.error}</Notice> : null}
		</form>
	);
}

export function StatusForm({ userId, status }: { userId: string; status: string }) {
	const [state, action] = useActionState<ActionResult, FormData>(setUserStatusAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="userId" value={userId} />
			<select name="status" defaultValue={status} className={selectClass}>
				<option value="ACTIVE">Active</option>
				<option value="SUSPENDED">Suspended (can be restored)</option>
				<option value="BANNED">Banned (number cannot sign up again)</option>
			</select>
			<input
				name="reason"
				required
				minLength={5}
				maxLength={500}
				className={inputClass}
				placeholder="Reason (kept in the audit log)"
			/>
			<Submit label="Save status" className={dangerButtonClass} />
			{state.error ? <Notice>{state.error}</Notice> : null}
			{state.message ? <Notice tone="done">{state.message}</Notice> : null}
		</form>
	);
}
