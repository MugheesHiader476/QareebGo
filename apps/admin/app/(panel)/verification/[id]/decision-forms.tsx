'use client';
/** Claim / approve / needs-info / reject forms and the CNIC reveal button for one application. */
import { checklistFor, REJECT_REASONS } from '@qareebgo/shared';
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
	approveAction,
	claimAction,
	needsInfoAction,
	rejectAction,
	revealCnicAction,
} from './actions';

const CHECK_LABELS: Record<string, string> = {
	cnicClear: 'CNIC photos are clear and not edited',
	cnicMatchesTyped: 'Name and number on the CNIC match what was typed',
	adult: 'Owner is 18 or older',
	selfieMatchesCnic: 'Selfie face matches the CNIC photo',
	shopPhotoAtPin: 'Shop photo was taken at the pin, inside the district',
	signboardMatches: 'Signboard matches the shop name',
	notDuplicateOrBanned: 'CNIC is not banned and not used on another account of this kind',
	// Riders (D-067: a driving licence is required for every vehicle)
	licenceValid: 'Driving licence is valid, matches the CNIC name and the vehicle type',
	vehicleMatchesRegistration: 'Vehicle photo matches the registration book',
	plateReadable: 'Number plate is readable and matches what was typed',
	emergencyContactCalled: 'Emergency contact was called and knows the rider',
};

const REASON_LABELS: Record<(typeof REJECT_REASONS)[number], string> = {
	CNIC_UNCLEAR: 'CNIC unclear or edited',
	CNIC_MISMATCH: 'CNIC does not match the details',
	UNDERAGE: 'Under 18',
	SELFIE_MISMATCH: 'Selfie does not match the CNIC',
	SHOP_NOT_FOUND_AT_LOCATION: 'No shop at this location',
	OUTSIDE_SERVICE_AREA: 'Outside our service area',
	DUPLICATE_OR_BANNED: 'Duplicate or banned identity',
	PROHIBITED_BUSINESS: 'Business not allowed on QareebGo',
	LICENCE_INVALID: 'Driving licence missing, expired or not matching',
	VEHICLE_MISMATCH: 'Vehicle does not match the papers',
	OTHER: 'Other',
};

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

export function ClaimForm({ id, label }: { id: string; label: string }) {
	const [state, action] = useActionState(claimAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="id" value={id} />
			<Submit label={label} />
			<Result state={state} />
		</form>
	);
}

export function DecisionForms({ id, subject }: { id: string; subject: 'SHOP' | 'RIDER' }) {
	const [approved, approve] = useActionState(approveAction, {});
	const [asked, ask] = useActionState(needsInfoAction, {});
	const [rejected, reject] = useActionState(rejectAction, {});
	return (
		<div className="space-y-6">
			<form action={approve} className="space-y-3">
				<input type="hidden" name="id" value={id} />
				<input type="hidden" name="subject" value={subject} />
				<fieldset className="space-y-2">
					<legend className="mb-2 font-semibold text-ink-strong">
						Checklist — tick every item to approve
					</legend>
					{checklistFor(subject).map((key) => (
						<label key={key} className="flex min-h-touch items-center gap-3 text-sm text-ink">
							<input
								type="checkbox"
								name={key}
								className="form-checkbox size-5 rounded text-brand-600"
							/>
							{CHECK_LABELS[key]}
						</label>
					))}
				</fieldset>
				<input
					name="note"
					placeholder="Note (optional, staff only)"
					className={inputClass}
					maxLength={500}
				/>
				<Submit label={subject === 'RIDER' ? 'Approve rider' : 'Approve shop'} />
				<Result state={approved} />
			</form>

			<form action={ask} className="space-y-3 border-t border-surface-line pt-5">
				<input type="hidden" name="id" value={id} />
				<label className="block text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">
						Ask the owner to fix (one item per line)
					</span>
					<textarea
						name="items"
						rows={3}
						className={inputClass}
						placeholder={'CNIC back photo is blurry\nShop photo does not show the signboard'}
					/>
				</label>
				<input
					name="note"
					placeholder="Message to the owner (optional)"
					className={inputClass}
					maxLength={500}
				/>
				<Submit label="Send back to fix" className={secondaryButtonClass} />
				<Result state={asked} />
			</form>

			<form action={reject} className="space-y-3 border-t border-surface-line pt-5">
				<input type="hidden" name="id" value={id} />
				<label className="block text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">Reject — reason</span>
					<select name="reasonCode" className={selectClass} defaultValue="OTHER">
						{REJECT_REASONS.map((r) => (
							<option key={r} value={r}>
								{REASON_LABELS[r]}
							</option>
						))}
					</select>
				</label>
				<textarea
					name="reason"
					rows={2}
					className={inputClass}
					placeholder="Explanation the owner will see"
					maxLength={500}
				/>
				<Submit label="Reject application" className={dangerButtonClass} />
				<Result state={rejected} />
			</form>
		</div>
	);
}

export function RevealCnic({ id, masked }: { id: string; masked: string | null }) {
	const [state, action] = useActionState(revealCnicAction, {});
	if (!masked) return <span className="text-ink-muted">Not entered</span>;
	return (
		<form action={action} className="flex flex-wrap items-center gap-3">
			<input type="hidden" name="id" value={id} />
			<span className="font-mono text-ink-strong">
				{state.ok && state.message ? state.message : masked}
			</span>
			{state.ok ? null : (
				<Submit label="Show full number (logged)" className={secondaryButtonClass} />
			)}
			{state.error ? <Notice>{state.error}</Notice> : null}
		</form>
	);
}
