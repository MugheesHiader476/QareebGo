/**
 * Buyer ↔ shop chat on one order (D-084).
 *  - Only the order's buyer and the shop's owner can read or write; anyone else gets 404.
 *  - Open while the order runs and for 3 days after it ends (delivered / completed / cancelled);
 *    read-only afterwards (409 CHAT_CLOSED).
 *  - Text up to 1000 characters and/or one photo (purpose CHAT, uploaded by the writer).
 *  - Reading marks the chat read for that side; the order views carry an unread count.
 *  - Each message → outbox `order.message` → the worker tells the other side (live + a push at
 *    most every 2 minutes per conversation).
 */
import { Injectable } from '@nestjs/common';
import { CHAT_OPEN_DAYS_AFTER, type ChatView } from '@qareebgo/shared';
import type { AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { OutboxService } from '../events/outbox.service.js';
import { StorageService } from '../files/storage.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

export type Side = 'BUYER' | 'SHOP';

const RUNNING = new Set([
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERY_FAILED',
	'DISPUTED',
]);
const DAY_MS = 86_400_000;

type ChatOrder = {
	id: string;
	orderNo: string;
	status: string;
	buyerUserId: string;
	deliveredAt: Date | null;
	completedAt: Date | null;
	cancelledAt: Date | null;
	updatedAt: Date;
	buyer: { fullName: string | null };
	shop: { name: string; ownerUserId: string };
};

/** Messages from the other side newer than this side's last read. */
export async function chatUnread(db: Db, orderId: string, side: Side): Promise<number> {
	const read = await db.orderChatRead.findUnique({
		where: { orderId_side: { orderId, side } },
		select: { lastReadAt: true },
	});
	return db.orderMessage.count({
		where: {
			orderId,
			side: side === 'BUYER' ? 'SHOP' : 'BUYER',
			...(read ? { createdAt: { gt: read.lastReadAt } } : {}),
		},
	});
}

export function chatOpen(
	o: Omit<ChatOrder, 'buyer' | 'shop' | 'orderNo' | 'buyerUserId' | 'id'>,
	now = new Date(),
) {
	if (RUNNING.has(o.status)) return true;
	const ended = o.completedAt ?? o.deliveredAt ?? o.cancelledAt ?? o.updatedAt;
	return now.getTime() - ended.getTime() < CHAT_OPEN_DAYS_AFTER * DAY_MS;
}

@Injectable()
export class ChatService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly outbox: OutboxService,
		private readonly rateLimit: RateLimitService,
		private readonly storage: StorageService,
	) {}

	private async order(user: AuthUser, orderId: string, side: Side): Promise<ChatOrder> {
		const o = await this.prisma.order.findFirst({
			where:
				side === 'BUYER'
					? { id: orderId, buyerUserId: user.id }
					: { id: orderId, shop: { ownerUserId: user.id } },
			select: {
				id: true,
				orderNo: true,
				status: true,
				buyerUserId: true,
				deliveredAt: true,
				completedAt: true,
				cancelledAt: true,
				updatedAt: true,
				buyer: { select: { fullName: true } },
				shop: { select: { name: true, ownerUserId: true } },
			},
		});
		if (!o) throw AppError.notFound('ORDER_NOT_FOUND');
		return o;
	}

	async view(user: AuthUser, orderId: string, side: Side): Promise<ChatView> {
		const o = await this.order(user, orderId, side);
		const rows = await this.prisma.orderMessage.findMany({
			where: { orderId: o.id },
			orderBy: { createdAt: 'desc' },
			take: 200,
		});
		rows.reverse();
		const photos = await this.photoUrls(rows.map((r) => r.photoFileId));
		await this.prisma.orderChatRead.upsert({
			where: { orderId_side: { orderId: o.id, side } },
			create: { orderId: o.id, side, lastReadAt: new Date() },
			update: { lastReadAt: new Date() },
		});
		return {
			orderId: o.id,
			orderNo: o.orderNo,
			withName: side === 'BUYER' ? o.shop.name : (o.buyer.fullName?.split(' ')[0] ?? '—'),
			canSend: chatOpen(o),
			items: rows.map((r) => ({
				id: r.id,
				from: r.side,
				mine: r.side === side,
				message: r.body,
				photoUrl: r.photoFileId ? (photos.get(r.photoFileId) ?? null) : null,
				at: r.createdAt.toISOString(),
			})),
		};
	}

	async send(
		user: AuthUser,
		orderId: string,
		side: Side,
		body: { message: string; photoFileId?: string },
	): Promise<ChatView> {
		const o = await this.order(user, orderId, side);
		if (!chatOpen(o))
			throw AppError.conflict(
				'CHAT_CLOSED',
				'This chat is closed — the order ended more than 3 days ago.',
			);
		await this.rateLimit.consume(`chat:${user.id}`, 30, 600);
		if (body.photoFileId) {
			const file = await this.prisma.file.findFirst({
				where: { id: body.photoFileId, ownerUserId: user.id },
				select: { purpose: true },
			});
			if (!file) throw AppError.notFound('FILE_NOT_FOUND');
			if (file.purpose !== 'CHAT')
				throw AppError.unprocessable('FILE_WRONG_PURPOSE', 'Upload the photo as a chat photo.');
		}
		await this.prisma.$transaction(async (tx) => {
			const m = await tx.orderMessage.create({
				data: {
					orderId: o.id,
					side,
					authorId: user.id,
					body: body.message,
					photoFileId: body.photoFileId ?? null,
				},
			});
			await tx.orderChatRead.upsert({
				where: { orderId_side: { orderId: o.id, side } },
				create: { orderId: o.id, side, lastReadAt: m.createdAt },
				update: { lastReadAt: m.createdAt },
			});
			await this.outbox.add(tx, {
				aggregateType: 'order',
				aggregateId: o.id,
				eventType: 'order.message',
				payload: {
					orderId: o.id,
					orderNo: o.orderNo,
					from: side,
					toUserId: side === 'BUYER' ? o.shop.ownerUserId : o.buyerUserId,
					shopName: o.shop.name,
				},
			});
		});
		return this.view(user, o.id, side);
	}

	/** Short-lived private links for photos that passed the check (never another person's file). */
	private async photoUrls(ids: (string | null)[]): Promise<Map<string, string>> {
		const wanted = ids.filter((x): x is string => Boolean(x));
		if (!wanted.length) return new Map();
		const files = await this.prisma.file.findMany({
			where: { id: { in: wanted }, status: 'READY', purpose: 'CHAT' },
			select: { id: true, key: true },
		});
		const out = new Map<string, string>();
		for (const f of files) out.set(f.id, await this.storage.presignGet(f.key, 300));
		return out;
	}
}
