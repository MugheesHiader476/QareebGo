/**
 * Ownership checks (docs/plan/05 §2.2 layer 3, CLAUDE.md rule 5).
 *
 * Every query for user-owned data must be SCOPED to the caller, e.g.
 *   prisma.address.findFirst({ where: { id, ...ownedBy(user) } })
 * and a missing row — whether it does not exist or belongs to someone else — is a 404.
 * Never fetch by id alone and compare afterwards.
 */
import { AppError } from '../common/app-error.js';
import type { AuthUser } from './auth-context.js';

/** Prisma `where` fragment limiting rows to the caller's own (`userId` column). */
export const ownedBy = (user: Pick<AuthUser, 'id'>) => ({ userId: user.id });

/** Throws the standard 404 when a scoped lookup found nothing. */
export function foundOr404<T>(row: T | null | undefined, code = 'NOT_FOUND'): T {
	if (row === null || row === undefined) throw AppError.notFound(code);
	return row;
}
