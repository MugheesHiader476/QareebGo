/**
 * Buyer ↔ shop chat on one order (D-084, D-085).
 *  - Only the order's buyer and the shop's owner can read or write; anyone else gets 404.
 *  - Open while the order runs and for 3 days after it ends (delivered / completed / cancelled);
 *    read-only afterwards (409 CHAT_CLOSED) or once staff locked it (409 CHAT_LOCKED).
 *  - Text up to 1000 characters and/or one photo (purpose CHAT, uploaded by the writer).
 *  - Reading marks the chat read for that side; the order views carry an unread count.
 *  - Each message → outbox `order.message` → the worker tells the other side (live + a push at
 *    most every 2 minutes per conversation).
 *  - Either side can report the other side's message; staff read chats (audited), dismiss a
 *    report or lock the order's chat.
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminChatReport,
	type AdminChatView,
	CHAT_OPEN_DAYS_AFTER,
	type ChatView,
} from '@qareebgo/shared';
import { AuditService } from '../admin/audit.service.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { OutboxService } from '../events/outbox.service.js';
import { StorageService } from '../files/storage.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

export type Side = 'BUYER' | 'SHOP';
type Reason = 'ABUSE' | 'SPAM' | 'SCAM' | 'OTHER';

const RUNNING = new Set([
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERY_FAILED',
	'DISPUTED',
]);
const DAY_MS = 86_400_000;

const ORDER_SELECT = {
	id: true,
	orderNo: true,
	status: true,
	buyerUserId: true,
	districtId: true,
	deliveredAt: true,
	completedAt: true,
	cancelledAt: true,
	chatLockedAt: true,
	updatedAt: true,
	buyer: { select: { fullName: true } },
	shop: { select: { name: true, ownerUserId: true } },
} as const;
type ChatOrder = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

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
	o: Pick<
		ChatOrder,
		'status' | 'completedAt' | 'deliveredAt' | 'cancelledAt' | 'updatedAt' | 'chatLockedAt'
	>,
	now = new Date(),
) {
	if (o.chatLockedAt) return false;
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
		private readonly audit: AuditService,
	) {}

	private async order(user: AuthUser, orderId: string, side: Side): Promise<ChatOrder> {
		const o = await this.prisma.order.findFirst({
			where:
				side === 'BUYER'
					? { id: orderId, buyerUserId: user.id }
					: { id: orderId, shop: { ownerUserId: user.id } },
			select: ORDER_SELECT,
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
			include: { reports: { where: { reporterUserId: user.id }, select: { id: true } } },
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
			locked: Boolean(o.chatLockedAt),
			items: rows.map((r) => ({
				id: r.id,
				from: r.side,
				mine: r.side === side,
				message: r.body,
				photoUrl: r.photoFileId ? (photos.get(r.photoFileId) ?? null) : null,
				at: r.createdAt.toISOString(),
				reportedByMe: r.reports.length > 0,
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
		if (o.chatLockedAt)
			throw AppError.conflict('CHAT_LOCKED', 'QareebGo closed this chat after a report.');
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

	/** Report the OTHER side's message (once per person per message — a repeat is a no-op). */
	async report(
		user: AuthUser,
		orderId: string,
		side: Side,
		messageId: string,
		body: { reason: Reason; note?: string },
	): Promise<ChatView> {
		const o = await this.order(user, orderId, side);
		const m = await this.prisma.orderMessage.findFirst({
			where: { id: messageId, orderId: o.id },
			select: { id: true, side: true },
		});
		if (!m) throw AppError.notFound('MESSAGE_NOT_FOUND');
		if (m.side === side)
			throw AppError.unprocessable('CANNOT_REPORT_OWN', 'You cannot report your own message.');
		await this.rateLimit.consume(`chat-report:${user.id}`, 10, 3600);
		try {
			await this.prisma.orderMessageReport.create({
				data: {
					messageId: m.id,
					orderId: o.id,
					reporterSide: side,
					reporterUserId: user.id,
					reason: body.reason,
					note: body.note ?? null,
				},
			});
		} catch (error) {
			if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'))
				throw error;
		}
		return this.view(user, o.id, side);
	}

	// ───────────────────────────── staff ─────────────────────────────

	private adminOrderWhere(admin: AuthAdmin, orderId: string): Prisma.OrderWhereInput {
		return {
			id: orderId,
			...(admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {}),
		};
	}

	/** A staff member reads an order's chat — every view is written to the audit log. */
	async adminView(
		admin: AuthAdmin,
		orderId: string,
		meta: { ip?: string; requestId?: string },
	): Promise<AdminChatView> {
		const o = await this.prisma.order.findFirst({
			where: this.adminOrderWhere(admin, orderId),
			select: ORDER_SELECT,
		});
		if (!o) throw AppError.notFound('ORDER_NOT_FOUND');
		const rows = await this.prisma.orderMessage.findMany({
			where: { orderId: o.id },
			orderBy: { createdAt: 'asc' },
			take: 500,
			include: { _count: { select: { reports: true } } },
		});
		const photos = await this.photoUrls(rows.map((r) => r.photoFileId));
		await this.audit.record({
			actorType: 'ADMIN',
			actorId: admin.id,
			action: 'chat.view',
			entityType: 'order',
			entityId: o.id,
			ip: meta.ip,
			requestId: meta.requestId,
		});
		return {
			orderId: o.id,
			orderNo: o.orderNo,
			shopName: o.shop.name,
			buyerName: o.buyer.fullName?.split(' ')[0] ?? '—',
			locked: Boolean(o.chatLockedAt),
			items: rows.map((r) => ({
				id: r.id,
				from: r.side,
				message: r.body,
				photoUrl: r.photoFileId ? (photos.get(r.photoFileId) ?? null) : null,
				at: r.createdAt.toISOString(),
				reports: r._count.reports,
			})),
		};
	}

	async adminReports(
		admin: AuthAdmin,
		status: 'OPEN' | 'DISMISSED' | 'CHAT_LOCKED',
	): Promise<{ items: AdminChatReport[] }> {
		const rows = await this.prisma.orderMessageReport.findMany({
			where: {
				status,
				...(admin.districtIds.length
					? { message: { order: { districtId: { in: admin.districtIds } } } }
					: {}),
			},
			orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
			take: 100,
			include: {
				message: { select: { body: true, side: true, order: { select: { orderNo: true } } } },
			},
		});
		return {
			items: rows.map((r) => ({
				id: r.id,
				orderId: r.orderId,
				orderNo: r.message.order.orderNo,
				messageId: r.messageId,
				message: r.message.body,
				from: r.message.side,
				reporterSide: r.reporterSide,
				reason: r.reason,
				note: r.note,
				status: r.status,
				at: r.createdAt.toISOString(),
			})),
		};
	}

	/** Dismiss a report, or lock the order's chat. Only an OPEN report can be decided (once). */
	async resolve(admin: AuthAdmin, reportId: string, action: 'DISMISS' | 'LOCK_CHAT') {
		const r = await this.prisma.orderMessageReport.findFirst({
			where: {
				id: reportId,
				...(admin.districtIds.length
					? { message: { order: { districtId: { in: admin.districtIds } } } }
					: {}),
			},
			select: { id: true, orderId: true },
		});
		if (!r) throw AppError.notFound('REPORT_NOT_FOUND');
		await this.prisma.$transaction(async (tx) => {
			const moved = await tx.orderMessageReport.updateMany({
				where: { id: r.id, status: 'OPEN' },
				data: {
					status: action === 'DISMISS' ? 'DISMISSED' : 'CHAT_LOCKED',
					resolvedBy: admin.id,
					resolvedAt: new Date(),
				},
			});
			if (moved.count !== 1)
				throw AppError.conflict('REPORT_DECIDED', 'This report was already decided.');
			if (action === 'LOCK_CHAT')
				await tx.order.updateMany({
					where: { id: r.orderId, chatLockedAt: null },
					data: { chatLockedAt: new Date() },
				});
		});
		return { ok: true };
	}

	/** Lock or unlock an order's chat directly (staff). */
	async setLock(admin: AuthAdmin, orderId: string, locked: boolean) {
		const o = await this.prisma.order.findFirst({
			where: this.adminOrderWhere(admin, orderId),
			select: { id: true },
		});
		if (!o) throw AppError.notFound('ORDER_NOT_FOUND');
		await this.prisma.order.update({
			where: { id: o.id },
			data: { chatLockedAt: locked ? new Date() : null },
		});
		return { locked };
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
