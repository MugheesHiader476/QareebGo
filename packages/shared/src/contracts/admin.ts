/**
 * Staff (admin panel) login and audit contracts (docs/plan/05 §3, 11).
 * Login: email + password → 6-digit authenticator code (set up with a QR code on first login).
 */
import { z } from 'zod';
import { AdminRole } from '../enums';

export const adminLoginBody = z
	.object({
		// Clean first, then check (spaces or capitals typed by staff are not an error).
		email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
		password: z.string().min(1).max(200),
	})
	.strict();
export type AdminLoginBody = z.input<typeof adminLoginBody>;

/** Password accepted; the next step is the authenticator code. */
export const adminLoginResponse = z.discriminatedUnion('step', [
	z.object({
		step: z.literal('TOTP_REQUIRED'),
		challengeToken: z.string(),
	}),
	z.object({
		step: z.literal('TOTP_SETUP'),
		challengeToken: z.string(),
		/** Turn into a QR code; the authenticator app scans it. */
		otpauthUrl: z.string().startsWith('otpauth://'),
		/** For typing into the app if scanning is not possible. */
		manualKey: z.string(),
	}),
]);
export type AdminLoginResponse = z.infer<typeof adminLoginResponse>;

export const adminTotpBody = z
	.object({
		challengeToken: z.string().min(20).max(2000),
		code: z.string().regex(/^\d{6}$/, 'The code has 6 digits'),
	})
	.strict();
export type AdminTotpBody = z.infer<typeof adminTotpBody>;

export const adminMe = z.object({
	id: z.uuid(),
	email: z.string(),
	fullName: z.string(),
	role: AdminRole.schema,
	permissions: z.array(z.string()),
	districtIds: z.array(z.uuid()),
});
export type AdminMe = z.infer<typeof adminMe>;

export const adminSession = z.object({
	accessToken: z.string(),
	accessTokenExpiresIn: z.number().int(),
	refreshToken: z.string(),
	/** Ends after 30 idle minutes (each refresh extends it) or 12 hours in total. */
	refreshTokenExpiresAt: z.iso.datetime(),
	admin: adminMe,
});
export type AdminSession = z.infer<typeof adminSession>;

export const adminRefreshBody = z.object({ refreshToken: z.string().min(20).max(200) }).strict();

export const auditLogQuery = z.object({
	entityType: z.string().max(50).optional(),
	entityId: z.string().max(64).optional(),
	actorId: z.uuid().optional(),
	action: z.string().max(100).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	cursor: z.string().max(200).optional(),
});
export type AuditLogQuery = z.input<typeof auditLogQuery>;

export const auditLogItem = z.object({
	id: z.uuid(),
	createdAt: z.iso.datetime(),
	actorType: z.enum(['ADMIN', 'USER', 'SYSTEM']),
	actorId: z.uuid().nullable(),
	/** Staff email for ADMIN actors (resolved by the API). */
	actorLabel: z.string().nullable(),
	action: z.string(),
	entityType: z.string().nullable(),
	entityId: z.string().nullable(),
	before: z.unknown().nullable(),
	after: z.unknown().nullable(),
	ip: z.string().nullable(),
	requestId: z.string().nullable(),
});
export type AuditLogItem = z.infer<typeof auditLogItem>;

export const auditLogPage = z.object({
	items: z.array(auditLogItem),
	nextCursor: z.string().nullable(),
});
export type AuditLogPage = z.infer<typeof auditLogPage>;
