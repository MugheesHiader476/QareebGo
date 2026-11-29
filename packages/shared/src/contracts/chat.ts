/**
 * Buyer ↔ shop chat on one order (D-084): agree on payment (e.g. an Easypaisa screenshot), size,
 * colour or timing without sharing phone numbers. Open while the order runs and for 3 days after
 * it ends; read-only after that.
 */
import { z } from 'zod';

export const CHAT_OPEN_DAYS_AFTER = 3;

export const chatMessageBody = z
	.object({
		message: z.string().trim().max(1000).default(''),
		photoFileId: z.uuid().optional(),
	})
	.strict()
	.refine((b) => b.message.length > 0 || Boolean(b.photoFileId), {
		message: 'Write a message or add a photo',
		path: ['message'],
	});
export type ChatMessageBody = z.input<typeof chatMessageBody>;

export const chatMessageView = z.object({
	id: z.uuid(),
	from: z.enum(['BUYER', 'SHOP']),
	/** True when the person reading wrote it (right-hand bubble). */
	mine: z.boolean(),
	message: z.string(),
	/** Short-lived private link (a few minutes) — null while the photo is still being checked. */
	photoUrl: z.url().nullable(),
	at: z.iso.datetime(),
	/** The reader already reported this message (D-085). */
	reportedByMe: z.boolean(),
});
export type ChatMessageView = z.infer<typeof chatMessageView>;

export const chatView = z.object({
	orderId: z.uuid(),
	orderNo: z.string(),
	/** The other side: the shop's name for the buyer, the buyer's first name for the shop. */
	withName: z.string(),
	canSend: z.boolean(),
	/** QareebGo staff closed this chat after a report (D-085). */
	locked: z.boolean(),
	/** Oldest first; the latest 200. */
	items: z.array(chatMessageView),
});
export type ChatView = z.infer<typeof chatView>;

// ───────────────────────────── reports & staff (D-085) ─────────────────────────────

export const CHAT_REPORT_REASONS = ['ABUSE', 'SPAM', 'SCAM', 'OTHER'] as const;

export const chatReportBody = z
	.object({
		reason: z.enum(CHAT_REPORT_REASONS),
		note: z.string().trim().max(300).optional(),
	})
	.strict();
export type ChatReportBody = z.input<typeof chatReportBody>;

export const adminChatMessage = z.object({
	id: z.uuid(),
	from: z.enum(['BUYER', 'SHOP']),
	message: z.string(),
	photoUrl: z.url().nullable(),
	at: z.iso.datetime(),
	reports: z.number().int(),
});
export const adminChatView = z.object({
	orderId: z.uuid(),
	orderNo: z.string(),
	shopName: z.string(),
	buyerName: z.string(),
	locked: z.boolean(),
	items: z.array(adminChatMessage),
});
export type AdminChatView = z.infer<typeof adminChatView>;

export const adminChatReport = z.object({
	id: z.uuid(),
	orderId: z.uuid(),
	orderNo: z.string(),
	messageId: z.uuid(),
	message: z.string(),
	from: z.enum(['BUYER', 'SHOP']),
	reporterSide: z.enum(['BUYER', 'SHOP']),
	reason: z.enum(CHAT_REPORT_REASONS),
	note: z.string().nullable(),
	status: z.enum(['OPEN', 'DISMISSED', 'CHAT_LOCKED']),
	at: z.iso.datetime(),
});
export type AdminChatReport = z.infer<typeof adminChatReport>;
export const adminChatReportPage = z.object({ items: z.array(adminChatReport) });

export const resolveChatReportBody = z
	.object({ action: z.enum(['DISMISS', 'LOCK_CHAT']) })
	.strict();
export const chatLockBody = z.object({ locked: z.boolean() }).strict();
