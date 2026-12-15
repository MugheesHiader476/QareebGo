'use client';
/** Small forms for riders & deliveries (assign, redispatch, suspend/tier, strike, prices). */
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
	assignRiderAction,
	cashHandoverAction,
	previewFeeAction,
	redispatchAction,
	saveFeeRuleAction,
	strikeAction,
	updateRiderAction,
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

export function AssignForm({
	deliveryId,
	orderId,
	riders,
}: {
	deliveryId: string;
	orderId: string;
	riders: { id: string; label: string }[];
}) {
	const [state, action] = useActionState(assignRiderAction, {});
	if (!riders.length)
		return <p className="text-sm text-ink-muted">No free rider is online in this district.</p>;
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="deliveryId" value={deliveryId} />
			<input type="hidden" name="orderId" value={orderId} />
			<select name="riderId" className={selectClass}>
				{riders.map((r) => (
					<option key={r.id} value={r.id}>
						{r.label}
					</option>
				))}
			</select>
			<input
				name="reason"
				required
				minLength={3}
				maxLength={300}
				className={inputClass}
				placeholder="Why this rider"
			/>
			<Submit label="Assign rider" />
			<Result state={state} />
		</form>
	);
}

export function RedispatchForm({ deliveryId, orderId }: { deliveryId: string; orderId: string }) {
	const [state, action] = useActionState(redispatchAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="deliveryId" value={deliveryId} />
			<input type="hidden" name="orderId" value={orderId} />
			<input
				name="reason"
				required
				minLength={3}
				maxLength={300}
				className={inputClass}
				placeholder="Why (e.g. rider phone off)"
			/>
			<label className="block text-sm">
				<span className="text-ink-muted">Extra for the rider (Rs, optional)</span>
				<input
					name="bumpRupees"
					type="number"
					min={0}
					max={5000}
					step={10}
					className={inputClass}
					defaultValue={0}
				/>
			</label>
			<Submit label="Unassign & search again" className={secondaryButtonClass} />
			<Result state={state} />
		</form>
	);
}

export function CashHandoverForm({ deliveryId, orderId }: { deliveryId: string; orderId: string }) {
	const [state, action] = useActionState(cashHandoverAction, {});
	return (
		<form action={action} className="space-y-3">
			<input type="hidden" name="deliveryId" value={deliveryId} />
			<input type="hidden" name="orderId" value={orderId} />
			<label className="flex min-h-touch items-center gap-2 text-sm">
				<input type="checkbox" name="confirm" className="form-checkbox size-5 rounded" /> I checked
				with the shop that it got this cash from the rider.
			</label>
			<Submit label="Cash given to shop" className={secondaryButtonClass} />
			<Result state={state} />
		</form>
	);
}

export function RiderStatusForm({
	riderId,
	status,
	tier,
	canSuspend,
}: {
	riderId: string;
	status: string;
	tier: string;
	canSuspend: boolean;
}) {
	const [state, action] = useActionState(updateRiderAction, {});
	const [struck, strike] = useActionState(strikeAction, {});
	if (!canSuspend) return <p className="text-sm text-ink-muted">Your role cannot change riders.</p>;
	return (
		<div className="space-y-5">
			<form action={action} className="space-y-3">
				<input type="hidden" name="riderId" value={riderId} />
				<label className="block text-sm">
					<span className="text-ink-muted">Account</span>
					<select name="status" className={selectClass} defaultValue="">
						<option value="">Keep ({status.toLowerCase()})</option>
						<option value="ACTIVE">Active</option>
						<option value="SUSPENDED">Suspended</option>
						<option value="BANNED">Banned</option>
					</select>
				</label>
				<label className="block text-sm">
					<span className="text-ink-muted">Trust level (sets parcel & cash limits)</span>
					<select name="trustTier" className={selectClass} defaultValue="">
						<option value="">Keep ({tier.toLowerCase()})</option>
						<option value="NEW">New — Rs 5,000 parcel / Rs 10,000 cash</option>
						<option value="STANDARD">Standard — Rs 25,000 / Rs 30,000</option>
						<option value="TRUSTED">Trusted — Rs 150,000 / Rs 75,000</option>
					</select>
				</label>
				<input
					name="reason"
					required
					minLength={3}
					maxLength={300}
					className={inputClass}
					placeholder="Reason (audit log)"
				/>
				<Submit label="Save" />
				<Result state={state} />
			</form>
			<form action={strike} className="space-y-3 border-t border-surface-line pt-4">
				<input type="hidden" name="riderId" value={riderId} />
				<input
					name="note"
					maxLength={300}
					className={inputClass}
					placeholder="What happened (optional)"
				/>
				<Submit label="Give a strike" className={dangerButtonClass} />
				<Result state={struck} />
			</form>
		</div>
	);
}

const VEHICLES = [
	['BIKE', 'Bike'],
	['RICKSHAW', 'Loader rickshaw'],
	['PICKUP', 'Pickup'],
] as const;

export type RuleDefaults = {
	vehicleClass: string;
	basePaisa: number;
	perKmPaisa: number;
	minPaisa: number;
	freeKm: number;
	platformCutBps: number;
	nightSurchargeBps: number;
};

function RuleFields({ rule }: { rule: RuleDefaults }) {
	const rs = (p: number) => String(p / 100);
	return (
		<div className="grid gap-3 sm:grid-cols-3">
			<label className="block text-sm">
				<span className="text-ink-muted">Base (Rs)</span>
				<input
					name="baseRupees"
					type="number"
					min={0}
					step={1}
					className={inputClass}
					defaultValue={rs(rule.basePaisa)}
				/>
			</label>
			<label className="block text-sm">
				<span className="text-ink-muted">Per km (Rs)</span>
				<input
					name="perKmRupees"
					type="number"
					min={0}
					step={1}
					className={inputClass}
					defaultValue={rs(rule.perKmPaisa)}
				/>
			</label>
			<label className="block text-sm">
				<span className="text-ink-muted">Minimum (Rs)</span>
				<input
					name="minRupees"
					type="number"
					min={0}
					step={1}
					className={inputClass}
					defaultValue={rs(rule.minPaisa)}
				/>
			</label>
			<label className="block text-sm">
				<span className="text-ink-muted">Free km</span>
				<input
					name="freeKm"
					type="number"
					min={0}
					max={50}
					step={0.5}
					className={inputClass}
					defaultValue={rule.freeKm}
				/>
			</label>
			<label className="block text-sm">
				<span className="text-ink-muted">QareebGo cut (%)</span>
				<input
					name="platformCutPercent"
					type="number"
					min={0}
					max={50}
					step={0.5}
					className={inputClass}
					defaultValue={rule.platformCutBps / 100}
				/>
			</label>
			<label className="block text-sm">
				<span className="text-ink-muted">Night extra 9 pm–7 am (%)</span>
				<input
					name="nightPercent"
					type="number"
					min={0}
					max={100}
					step={1}
					className={inputClass}
					defaultValue={rule.nightSurchargeBps / 100}
				/>
			</label>
		</div>
	);
}

export function FeeRuleForm({ districtId, rule }: { districtId: string; rule: RuleDefaults }) {
	const [saved, save] = useActionState(saveFeeRuleAction, {});
	const [preview, run] = useActionState(previewFeeAction, {});
	const label = VEHICLES.find(([v]) => v === rule.vehicleClass)?.[1] ?? rule.vehicleClass;
	return (
		<div className="space-y-4">
			<form action={save} className="space-y-3">
				<input type="hidden" name="districtId" value={districtId} />
				<input type="hidden" name="vehicleClass" value={rule.vehicleClass} />
				<RuleFields rule={rule} />
				<Submit label={`Save ${label} prices`} />
				<Result state={saved} />
			</form>
			<form
				action={run}
				className="flex flex-wrap items-end gap-3 border-t border-surface-line pt-4">
				<input type="hidden" name="vehicleClass" value={rule.vehicleClass} />
				<div className="hidden">
					<RuleFields rule={rule} />
				</div>
				<label className="block text-sm">
					<span className="text-ink-muted">Try a distance (km)</span>
					<input
						name="distanceKm"
						type="number"
						min={0}
						max={200}
						step={0.5}
						className={inputClass}
						defaultValue={3}
					/>
				</label>
				<label className="flex min-h-touch items-center gap-2 text-sm">
					<input type="checkbox" name="night" className="form-checkbox size-5 rounded" /> Night
				</label>
				<Submit label="Preview (saved prices)" className={secondaryButtonClass} />
				<div className="w-full">
					<Result state={preview} />
				</div>
			</form>
		</div>
	);
}
