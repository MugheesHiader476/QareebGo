'use client';
/** Forms for the pilot numbers page: rebuild now, and turn a shop's auto-accept off. */
import { useActionState } from 'react';
import { dangerButtonClass, inputClass, Notice, secondaryButtonClass } from '@/components/ui';
import type { ActionResult } from '@/lib/auth';
import { autoAcceptOffAction, refreshKpiAction } from './actions';

function Result({ state }: { state: ActionResult }) {
	if (state.error) return <Notice>{state.error}</Notice>;
	if (state.message) return <Notice tone="done">{state.message}</Notice>;
	return null;
}

export function RefreshForm() {
	const [state, action, pending] = useActionState(refreshKpiAction, {});
	return (
		<form action={action} className="space-y-2">
			<button type="submit" disabled={pending} className={secondaryButtonClass}>
				{pending ? 'Please wait…' : 'Rebuild now'}
			</button>
			<Result state={state} />
		</form>
	);
}

export function AutoAcceptOffForm({ shopId }: { shopId: string }) {
	const [state, action, pending] = useActionState(autoAcceptOffAction, {});
	if (state.ok) return <Result state={state} />;
	return (
		<form action={action} className="flex flex-wrap items-start gap-2">
			<input type="hidden" name="shopId" value={shopId} />
			<input
				name="reason"
				required
				minLength={5}
				maxLength={300}
				className={`${inputClass} max-w-56`}
				placeholder="Why turn it off"
				aria-label="Why turn auto-accept off"
			/>
			<button type="submit" disabled={pending} className={dangerButtonClass}>
				{pending ? 'Please wait…' : 'Turn off'}
			</button>
			<Result state={state} />
		</form>
	);
}
