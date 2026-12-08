/**
 * Admin permission matrix (docs/plan/05 §3). The API checks these — hiding a button in the
 * admin panel is NOT security.
 */
import type { AdminRole } from '../generated/prisma/enums.js';

export const ADMIN_PERMISSIONS = [
	'kyc.review',
	'kyc.documents.view',
	'users.suspend',
	/** Issue a one-time password reset code after an identity check (D-089). */
	'users.login_reset',
	'catalog.manage',
	'orders.view',
	'orders.manage',
	'tickets.manage',
	'finance.refunds',
	'finance.deposits',
	'finance.payouts',
	'settings.manage',
	'admins.manage',
	'audit.view',
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
	SUPER_ADMIN: ADMIN_PERMISSIONS,
	OPS: [
		'kyc.review',
		'kyc.documents.view',
		'users.suspend',
		'users.login_reset',
		'orders.view',
		'orders.manage',
		'tickets.manage',
		'audit.view',
	],
	FINANCE: ['finance.refunds', 'finance.deposits', 'finance.payouts', 'orders.view'],
	CATALOG: ['catalog.manage'],
	SUPPORT: ['orders.view', 'tickets.manage'],
};

export const hasPermission = (role: AdminRole, permission: AdminPermission): boolean =>
	ROLE_PERMISSIONS[role].includes(permission);

export const permissionsFor = (role: AdminRole): AdminPermission[] => [...ROLE_PERMISSIONS[role]];
