'use client';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { dangerButtonClass, inputClass, Notice, selectClass } from '@/components/ui';
import { cancelOrderAction } from './actions';

const REASONS = [
	['SHOP_UNREACHABLE', 'Shop not answering'],
	['BUYER_REQUEST', 'Buyer asked to cancel'],
	['FRAUD_SUSPECTED', 'Looks like fraud'],
	['STUCK', 'Order stuck too long'],
	['OTHER', 'Other'],
] as const;

function Submit() {
	const { pending } = useFormStatus();
	return (
		<button type="submit" disabled={pending} className={dangerButtonClass}>
			{pending ? 'Please wait…' : 'Cancel order'}
		</button>
	);
}

export function CancelOrderForm({ id }: { id: string }) {
	const [state, action] = useActionState(cancelOrderAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="id" value={id} />
			<select name="reasonCode" className={selectClass} defaultValue="SHOP_UNREACHABLE">
				{REASONS.map(([value, label]) => (
					<option key={value} value={value}>
						{label}
					</option>
				))}
			</select>
			<input
				name="note"
				required
				minLength={3}
				maxLength={500}
				className={inputClass}
				placeholder="What happened (kept in the history)"
			/>
			<Submit />
			{state.error ? <Notice>{state.error}</Notice> : null}
			{state.message ? <Notice tone="done">{state.message}</Notice> : null}
		</form>
	);
}
