/**
 * District scope of a staff list (05 §3, rule 5). A `districtId` filter narrows the staff member's own
 * districts and never widens them: a district outside the scope is 404, like any record that is not yours.
 */
import { AppError } from '../common/app-error.js';
import type { AuthAdmin } from './auth-context.js';

/** Districts the list may show; null = every district. */
export function staffDistricts(admin: AuthAdmin, requested?: string): string[] | null {
	if (requested) {
		if (admin.districtIds.length && !admin.districtIds.includes(requested))
			throw AppError.notFound('DISTRICT_NOT_FOUND');
		return [requested];
	}
	return admin.districtIds.length ? [...admin.districtIds] : null;
}

/** Prisma filter on a `districtId` column for these districts. */
export const districtWhere = (districts: string[] | null) =>
	districts ? { districtId: { in: districts } } : {};
