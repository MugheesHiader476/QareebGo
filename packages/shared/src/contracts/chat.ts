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
});
export type ChatMessageView = z.infer<typeof chatMessageView>;

export const chatView = z.object({
	orderId: z.uuid(),
	orderNo: z.string(),
	/** The other side: the shop's name for the buyer, the buyer's first name for the shop. */
	withName: z.string(),
	canSend: z.boolean(),
	/** Oldest first; the latest 200. */
	items: z.array(chatMessageView),
});
export type ChatView = z.infer<typeof chatView>;
