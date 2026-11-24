/**
 * One phone number = one account type (D-082). Buyer-only actions (quote, order, delivery
 * addresses) and the shop / rider applications check it here.
 */
import { type AccountType, accountTypeOf } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import type { AuthUser } from './auth-context.js';

const LABEL: Record<AccountType, string> = {
	BUYER: 'a buyer',
	SHOP_OWNER: 'a shop owner',
	RIDER: 'a rider',
};

export function mismatch(registeredAs: AccountType) {
	return AppError.conflict(
		'ACCOUNT_TYPE_MISMATCH',
		`This number is registered as ${LABEL[registeredAs]}. One number can have only one kind of account.`,
		{ registeredAs },
	);
}

/** Throws 409 ACCOUNT_TYPE_MISMATCH unless the caller's account is of this type. */
export function requireAccountType(user: AuthUser, expected: AccountType): void {
	const actual = accountTypeOf(user.roles);
	if (actual !== expected) throw mismatch(actual);
}
