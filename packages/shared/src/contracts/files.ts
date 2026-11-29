/**
 * Photo upload contracts (docs/plan/06 §2, 05 §4.3).
 * Flow: ask for an upload link → PUT the photo straight to storage → tell the API "complete" →
 * the server checks and cleans it → poll GET /files/:id until READY (or REJECTED).
 */
import { z } from 'zod';
import { FilePurpose } from '../enums';

export const UPLOAD_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Largest accepted original per purpose (phones compress before upload — plan 10 §1). */
export const MAX_UPLOAD_BYTES: Record<FilePurpose, number> = {
	PRODUCT_IMAGE: 3 * 1024 * 1024,
	KYC: 6 * 1024 * 1024,
	PROOF: 4 * 1024 * 1024,
	DEPOSIT_PROOF: 4 * 1024 * 1024,
	TICKET: 4 * 1024 * 1024,
	CHAT: 4 * 1024 * 1024,
};

export const uploadUrlBody = z
	.object({
		purpose: FilePurpose.schema,
		mime: z.enum(UPLOAD_MIME_TYPES),
		sizeBytes: z.number().int().positive(),
	})
	.strict()
	.refine((v) => v.sizeBytes <= MAX_UPLOAD_BYTES[v.purpose], {
		message: 'This photo is too large. Please take it again.',
		path: ['sizeBytes'],
	});
export type UploadUrlBody = z.infer<typeof uploadUrlBody>;

export const uploadUrlResponse = z.object({
	fileId: z.uuid(),
	url: z.url(),
	method: z.literal('PUT'),
	/** Send exactly these headers with the PUT. */
	headers: z.record(z.string(), z.string()),
	expiresInSec: z.number().int(),
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponse>;

export const FileState = z.enum(['PENDING_UPLOAD', 'READY', 'REJECTED']);

export const fileView = z.object({
	id: z.uuid(),
	purpose: FilePurpose.schema,
	status: FileState,
	/** Viewable URL when READY (short-lived for private photos). */
	url: z.url().nullable(),
	/** Product photos only: small/medium/large WebP copies. */
	variants: z.record(z.string(), z.url()).nullable(),
	width: z.number().int().nullable(),
	height: z.number().int().nullable(),
	rejectReason: z.string().nullable(),
});
export type FileView = z.infer<typeof fileView>;
