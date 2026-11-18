/**
 * Shop / rider verification (KYC) status rules (docs/plan/05 §4.1).
 *
 *   DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | NEEDS_INFO
 *   NEEDS_INFO → SUBMITTED (owner fixes and resubmits)
 *   REJECTED → DRAFT (owner may re-apply after REAPPLY_AFTER_DAYS; a new attempt is a new row)
 */
import { VerificationStatus } from '../enums';
import { defineMachine } from './machine';

/** After a rejection the owner may apply again after this many days. */
export const REAPPLY_AFTER_DAYS = 7;
/** A reviewer's claim lapses after this long without a decision, so another reviewer can take it. */
export const REVIEW_CLAIM_MINUTES = 30;

export const verificationMachine = defineMachine<VerificationStatus>({
	name: 'verification',
	states: VerificationStatus.values,
	initial: 'DRAFT',
	terminal: ['APPROVED'],
	transitions: [
		{
			from: 'DRAFT',
			to: 'SUBMITTED',
			actors: ['SHOP', 'RIDER'],
			description: 'All required details and photos sent',
		},
		{
			from: 'SUBMITTED',
			to: 'UNDER_REVIEW',
			actors: ['ADMIN'],
			description: 'A reviewer claimed it',
		},
		{
			from: 'UNDER_REVIEW',
			to: 'APPROVED',
			actors: ['ADMIN'],
			description: 'Every checklist item ticked',
		},
		{
			from: 'UNDER_REVIEW',
			to: 'REJECTED',
			actors: ['ADMIN'],
			description: 'Rejected with a reason',
		},
		{
			from: 'UNDER_REVIEW',
			to: 'NEEDS_INFO',
			actors: ['ADMIN'],
			description: 'Something must be fixed',
		},
		{
			from: 'NEEDS_INFO',
			to: 'SUBMITTED',
			actors: ['SHOP', 'RIDER'],
			description: 'Owner fixed it and resubmitted',
		},
		{
			from: 'REJECTED',
			to: 'DRAFT',
			actors: ['SHOP', 'RIDER'],
			description: `Re-apply after ${REAPPLY_AFTER_DAYS} days`,
		},
	],
});

/** Statuses in which the owner may still edit the application. */
export const VERIFICATION_EDITABLE: readonly VerificationStatus[] = ['DRAFT', 'NEEDS_INFO'];
