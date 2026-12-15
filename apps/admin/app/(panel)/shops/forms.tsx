'use client';
/** Forms on the shop page: pause / restore, hide a review, credit or charge. */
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
import { adjustShopAction, hideReviewAction, setShopStatusAction } from './actions';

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

export function ShopStatusForm({
	shopId,
	paused,
	ownerActive,
}: {
	shopId: string;
	paused: boolean;
	ownerActive: boolean;
}) {
	const [state, action] = useActionState(setShopStatusAction, {});
	if (paused && !ownerActive)
		return (
			<p className="text-sm text-ink-muted">
				The owner’s account is suspended or banned. Restore the account under Users first; a shop
				paused with the account then comes back by itself.
			</p>
		);
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="shopId" value={shopId} />
			<input type="hidden" name="status" value={paused ? 'ACTIVE' : 'SUSPENDED'} />
			<input
				name="reason"
				required
				minLength={5}
				maxLength={500}
				className={inputClass}
				placeholder={paused ? 'Why it may sell again' : 'Why (e.g. fake products reported)'}
			/>
			<Submit
				label={paused ? 'Restore shop' : 'Pause shop'}
				className={paused ? buttonClass : dangerButtonClass}
			/>
			<Result state={state} />
		</form>
	);
}

export function HideReviewButton({
	shopId,
	reviewId,
	hidden,
}: {
	shopId: string;
	reviewId: string;
	hidden: boolean;
}) {
	const [state, action] = useActionState(hideReviewAction, {});
	return (
		<form action={action} className="inline">
			<input type="hidden" name="shopId" value={shopId} />
			<input type="hidden" name="reviewId" value={reviewId} />
			<input type="hidden" name="hidden" value={hidden ? 'false' : 'true'} />
			<Submit label={hidden ? 'Show again' : 'Hide'} className={secondaryButtonClass} />
			{state.error ? <Notice>{state.error}</Notice> : null}
		</form>
	);
}

export function AdjustmentForm({ shopId }: { shopId: string }) {
	const [state, action] = useActionState(adjustShopAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="shopId" value={shopId} />
			<div className="grid gap-3 sm:grid-cols-2">
				<label className="block text-sm">
					<span className="text-ink-muted">Type</span>
					<select name="direction" className={selectClass} defaultValue="CREDIT">
						<option value="CREDIT">Credit — QareebGo owes the shop</option>
						<option value="CHARGE">Charge — the shop owes QareebGo</option>
					</select>
				</label>
				<label className="block text-sm">
					<span className="text-ink-muted">Amount (Rs, whole rupees)</span>
					<input
						name="rupees"
						type="number"
						required
						min={1}
						max={100000}
						step={1}
						className={inputClass}
					/>
				</label>
			</div>
			<input
				name="reason"
				required
				minLength={5}
				maxLength={300}
				className={inputClass}
				placeholder="Reason (shown on the shop’s bill)"
			/>
			<label className="flex min-h-touch items-center gap-2 text-sm">
				<input type="checkbox" name="confirm" className="form-checkbox size-5 rounded" /> I checked
				the amount. Entries are never changed — a mistake needs a new opposite entry.
			</label>
			<Submit label="Record" />
			<Result state={state} />
		</form>
	);
}
