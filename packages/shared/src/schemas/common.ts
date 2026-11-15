/**
 * Reusable Zod schemas. Every API request/response schema is built from these so the
 * server and the apps validate exactly the same way (docs/plan/06-api-spec.md §1).
 */
import { z } from 'zod';
import { Lang } from '../enums';
import { isValidLatLng } from '../geo/haversine';
import { normaliseCnic, normalisePkMobile } from '../text/identity';

export const idSchema = z.uuid();

/** Whole, non-negative paisa (e.g. a price). */
export const paisaSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** Basis points 0–10000 (1 % = 100). */
export const bpsSchema = z.number().int().min(0).max(10_000);

export const langSchema = Lang.schema;

/** Accepts any common way of typing a Pakistani mobile number; outputs E.164. */
export const pkMobileSchema = z.string().transform((value, ctx) => {
	const e164 = normalisePkMobile(value);
	if (!e164) {
		ctx.addIssue({ code: 'custom', message: 'Enter a Pakistani mobile number like 0300 1234567' });
		return z.NEVER;
	}
	return e164;
});

/** CNIC typed with or without dashes; outputs 13 digits. */
export const cnicSchema = z.string().transform((value, ctx) => {
	const cnic = normaliseCnic(value);
	if (!cnic) {
		ctx.addIssue({ code: 'custom', message: 'CNIC must have 13 digits, like 35202-1234567-3' });
		return z.NEVER;
	}
	return cnic;
});

export const latLngSchema = z
	.object({ lat: z.number(), lng: z.number() })
	.refine(isValidLatLng, { message: 'Invalid location' });

/** `?limit=20&cursor=…` — cursor pagination, max 50 per page. */
export const paginationQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(50).default(20),
	cursor: z.string().min(1).max(512).optional(),
});

export const paginatedSchema = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** The error body every API error uses. */
export const apiErrorSchema = z.object({
	error: z.object({
		code: z.string(),
		message: z.string(),
		details: z.unknown().optional(),
		requestId: z.string().optional(),
	}),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
