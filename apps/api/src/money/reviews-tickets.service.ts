/**
 * Ratings and complaints (task 5.6; owner answers D-074):
 *  - After delivery the buyer rates the shop (stars, tags, comment) and, for rider deliveries,
 *    the rider (stars, tags) — once, within 7 days. Ratings show to buyers at once (shop page).
 *    Comments lose phone numbers/links; staff can hide a review.
 *  - Not satisfied? The buyer opens a complaint within 24 h of delivery → the order is DISPUTED
 *    (the 24-h completion waits). The SHOP refunds the buyer itself if it agrees; the shop can
 *    answer in the complaint. Staff resolve it → order COMPLETED, optionally with a commission
 *    credit to the shop and a strike for the rider.
 */
import { Injectable } from '@nestjs/common';
import {
	findProhibited,
	type openTicketBody,
	type OrderAfterSalesView,
	type resolveTicketBody,
	type reviewBody,
	stripContactInfo,
	type TicketView,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { DispatchService } from '../delivery/dispatch.service.js';
import { OutboxService } from '../events/outbox.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { OrdersService } from '../orders/orders.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { findMyShop } from '../shops/shop-access.js';
import { AdminMoneyService } from './admin-money.service.js';

const REVIEW_DAYS = 7;
const COMPLAINT_HOURS = 24;
const OPEN: ('OPEN' | 'IN_PROGRESS')[] = ['OPEN', 'IN_PROGRESS'];

const cleanText = (text: string | undefined) => {
	if (!text) return null;
	const cleaned = stripContactInfo(text).replace(/\s+/g, ' ').trim();
	return cleaned || null;
};

type TicketRow = Prisma.TicketGetPayload<{
	include: { messages: true; order: { include: { shop: true } } };
}>;

@Injectable()
export class ReviewsTicketsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly orders: OrdersService,
		private readonly outbox: OutboxService,
		private readonly money: AdminMoneyService,
		private readonly dispatch: DispatchService,
		private readonly rateLimit: RateLimitService,
	) {}

	private async buyerOrder(user: AuthUser, orderId: string) {
		const o = await this.prisma.order.findFirst({
			where: { id: orderId, buyerUserId: user.id },
			include: {
				delivery: { select: { status: true, riderId: true } },
				shop: { select: { ownerUserId: true, name: true } },
			},
		});
		if (!o) throw AppError.notFound('ORDER_NOT_FOUND');
		return o;
	}

	async afterSales(user: AuthUser, orderId: string): Promise<OrderAfterSalesView> {
		const o = await this.buyerOrder(user, orderId);
		const delivered = ['DELIVERED', 'COMPLETED', 'DISPUTED'].includes(o.status) && o.deliveredAt;
		const reviews = await this.prisma.review.findMany({
			where: { orderId: o.id, authorUserId: user.id },
		});
		const ticket = await this.prisma.ticket.findFirst({
			where: { orderId: o.id, openedByUserId: user.id },
			orderBy: { createdAt: 'desc' },
		});
		const now = Date.now();
		const complaintUntil = o.deliveredAt
			? new Date(o.deliveredAt.getTime() + COMPLAINT_HOURS * 3_600_000)
			: null;
		const shopReview = reviews.find((r) => r.targetType === 'SHOP');
		const riderReview = reviews.find((r) => r.targetType === 'RIDER');
		return {
			canReview:
				Boolean(delivered) &&
				!shopReview &&
				now - (o.deliveredAt?.getTime() ?? 0) < REVIEW_DAYS * 86_400_000,
			canRateRider: Boolean(o.delivery?.status === 'DELIVERED' && o.delivery.riderId),
			myReview: shopReview
				? { shopStars: shopReview.stars, riderStars: riderReview?.stars ?? null }
				: null,
			canComplain:
				o.status === 'DELIVERED' &&
				!ticket &&
				complaintUntil !== null &&
				complaintUntil.getTime() > now,
			complaintUntil: complaintUntil?.toISOString() ?? null,
			ticketId: ticket?.id ?? null,
		};
	}

	/** Shop (and rider) rating in one go; averages are updated in the same transaction. */
	async review(
		user: AuthUser,
		orderId: string,
		body: z.output<typeof reviewBody>,
	): Promise<OrderAfterSalesView> {
		const o = await this.buyerOrder(user, orderId);
		const state = await this.afterSales(user, orderId);
		// No rating your own shop (an owner ordering from their own shop).
		if (o.shop.ownerUserId === user.id)
			throw AppError.conflict('REVIEW_NOT_ALLOWED', 'You cannot rate your own shop.');
		if (!state.canReview)
			throw AppError.conflict(
				'REVIEW_NOT_ALLOWED',
				'You can rate an order once, within 7 days of delivery.',
			);
		if (body.rider && !state.canRateRider)
			throw AppError.unprocessable('NO_RIDER', 'No QareebGo rider delivered this order.');
		const comment = cleanText(body.shop.comment);
		const hidden = comment ? findProhibited(comment) !== null : false;
		try {
			await this.prisma.$transaction(async (tx) => {
				await tx.review.create({
					data: {
						orderId: o.id,
						authorUserId: user.id,
						targetType: 'SHOP',
						targetId: o.shopId,
						stars: body.shop.stars,
						tags: body.shop.tags,
						comment,
						isHidden: hidden,
					},
				});
				await this.bumpRating(tx, 'shops', o.shopId, body.shop.stars);
				if (body.rider && o.delivery?.riderId) {
					await tx.review.create({
						data: {
							orderId: o.id,
							authorUserId: user.id,
							targetType: 'RIDER',
							targetId: o.delivery.riderId,
							stars: body.rider.stars,
							tags: body.rider.tags,
						},
					});
					await this.bumpRating(tx, 'rider_profiles', o.delivery.riderId, body.rider.stars);
				}
			});
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict('REVIEW_NOT_ALLOWED', 'You already rated this order.');
			throw error;
		}
		return this.afterSales(user, orderId);
	}

	private async bumpRating(tx: Db, table: 'shops' | 'rider_profiles', id: string, stars: number) {
		// Running average, 1 decimal place (the column is numeric(2,1)).
		if (table === 'shops')
			await tx.$executeRaw`
				UPDATE shops SET rating_avg = round((rating_avg * rating_count + ${stars}) / (rating_count + 1), 1),
				                 rating_count = rating_count + 1 WHERE id = ${id}::uuid`;
		else
			await tx.$executeRaw`
				UPDATE rider_profiles SET rating_avg = round((rating_avg * rating_count + ${stars}) / (rating_count + 1), 1),
				                          rating_count = rating_count + 1 WHERE id = ${id}::uuid`;
	}

	/** Public: a shop's visible reviews, newest first, with the buyer's first name only. */
	async shopReviews(shopId: string, q: { limit: number; cursor?: string }) {
		const shop = await this.prisma.shop.findFirst({
			where: { id: shopId, status: 'ACTIVE' },
			select: { ratingAvg: true, ratingCount: true },
		});
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND');
		const rows = await this.prisma.review.findMany({
			where: {
				targetType: 'SHOP',
				targetId: shopId,
				isHidden: false,
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: { author: { select: { fullName: true } } },
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			ratingAvg: Number(shop.ratingAvg),
			ratingCount: shop.ratingCount,
			items: page.map((r) => ({
				id: r.id,
				stars: r.stars,
				tags: r.tags,
				comment: r.comment,
				author: (r.author.fullName ?? '').split(' ')[0] || '—',
				at: r.createdAt.toISOString(),
			})),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	// ───────────────────────────── complaints ─────────────────────────────

	async openTicket(
		user: AuthUser,
		orderId: string,
		body: z.output<typeof openTicketBody>,
	): Promise<TicketView> {
		await this.rateLimit.consume(`ticket:${user.id}`, 20, 3600);
		const o = await this.buyerOrder(user, orderId);
		const state = await this.afterSales(user, orderId);
		if (!state.canComplain)
			throw AppError.conflict(
				'COMPLAINT_NOT_ALLOWED',
				'Complaints are possible within 24 hours of delivery, once per order.',
			);
		await this.checkPhoto(user, body.photoFileId);
		const full = await this.orders.loadAny(o.id);
		const ticket = await this.prisma.$transaction(async (tx) => {
			const t = await tx.ticket.create({
				data: {
					orderId: o.id,
					openedByUserId: user.id,
					category: body.category,
					messages: {
						create: {
							authorType: 'USER',
							authorId: user.id,
							body: body.message,
							attachmentFileId: body.photoFileId ?? null,
						},
					},
				},
			});
			await this.orders.move(tx, full, 'DISPUTED', 'BUYER', user.id, {
				reason: body.category,
				meta: { ticketId: t.id },
			});
			await this.outbox.add(tx, {
				aggregateType: 'ticket',
				aggregateId: t.id,
				eventType: 'ticket.opened',
				payload: {
					ticketId: t.id,
					orderId: o.id,
					orderNo: o.orderNo,
					shopUserId: o.shop.ownerUserId,
					buyerUserId: user.id,
				},
			});
			return t;
		});
		return this.view(await this.load({ id: ticket.id }), 'BUYER');
	}

	private async checkPhoto(user: AuthUser, fileId?: string) {
		if (!fileId) return;
		const file = await this.prisma.file.findFirst({ where: { id: fileId, ownerUserId: user.id } });
		if (!file) throw AppError.notFound('FILE_NOT_FOUND');
		if (file.purpose !== 'TICKET')
			throw AppError.unprocessable('FILE_WRONG_PURPOSE', 'Upload the photo as a complaint photo.');
	}

	private async load(where: Prisma.TicketWhereInput): Promise<TicketRow> {
		const t = await this.prisma.ticket.findFirst({
			where,
			include: { messages: { orderBy: { createdAt: 'asc' } }, order: { include: { shop: true } } },
		});
		if (!t) throw AppError.notFound('TICKET_NOT_FOUND');
		return t;
	}

	private view(t: TicketRow, viewer: 'BUYER' | 'SHOP' | 'ADMIN'): TicketView {
		const shopUser = t.order?.shop.ownerUserId;
		return {
			id: t.id,
			orderId: t.orderId,
			orderNo: t.order?.orderNo ?? null,
			shopName: t.order?.shop.name ?? null,
			category: t.category,
			status: t.status,
			resolution: t.resolution,
			createdAt: t.createdAt.toISOString(),
			messages: t.messages.map((m) => ({
				id: m.id,
				from:
					m.authorType === 'ADMIN' || m.authorType === 'SYSTEM'
						? 'QAREEBGO'
						: m.authorId === shopUser
							? 'SHOP'
							: 'BUYER',
				body: m.body,
				hasPhoto: Boolean(m.attachmentFileId),
				at: m.createdAt.toISOString(),
			})),
			canReply: OPEN.includes(t.status as 'OPEN') && (viewer !== 'ADMIN' || true),
		};
	}

	async buyerTicket(user: AuthUser, id: string) {
		return this.view(await this.load({ id, openedByUserId: user.id }), 'BUYER');
	}

	private async shopWhere(user: AuthUser): Promise<Prisma.TicketWhereInput> {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('TICKET_NOT_FOUND');
		return { order: { shopId: shop.id } };
	}

	async shopTickets(user: AuthUser, q: { limit: number; cursor?: string }) {
		const where = await this.shopWhere(user);
		const rows = await this.prisma.ticket.findMany({
			where: { ...where, ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
			include: { messages: true, order: { include: { shop: true } } },
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((t) => {
				const { messages: _m, ...rest } = this.view(t, 'SHOP');
				return rest;
			}),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async shopTicket(user: AuthUser, id: string) {
		return this.view(await this.load({ id, ...(await this.shopWhere(user)) }), 'SHOP');
	}

	async reply(
		user: AuthUser,
		id: string,
		as: 'BUYER' | 'SHOP',
		body: { message: string; photoFileId?: string },
	) {
		const t =
			as === 'BUYER'
				? await this.load({ id, openedByUserId: user.id })
				: await this.load({ id, ...(await this.shopWhere(user)) });
		if (!OPEN.includes(t.status as 'OPEN'))
			throw AppError.conflict('TICKET_CLOSED', 'This complaint is closed.');
		await this.rateLimit.consume(`ticket:${user.id}`, 20, 3600);
		await this.checkPhoto(user, body.photoFileId);
		await this.prisma.$transaction(async (tx) => {
			await tx.ticketMessage.create({
				data: {
					ticketId: t.id,
					authorType: 'USER',
					authorId: user.id,
					body: body.message,
					attachmentFileId: body.photoFileId ?? null,
				},
			});
			await this.outbox.add(tx, {
				aggregateType: 'ticket',
				aggregateId: t.id,
				eventType: 'ticket.message',
				payload: {
					ticketId: t.id,
					orderNo: t.order?.orderNo ?? '',
					from: as,
					toUserId: as === 'BUYER' ? (t.order?.shop.ownerUserId ?? null) : t.openedByUserId,
				},
			});
		});
		return as === 'BUYER' ? this.buyerTicket(user, id) : this.shopTicket(user, id);
	}

	// ───────────────────────────── staff ─────────────────────────────

	private adminWhere(admin: AuthAdmin): Prisma.TicketWhereInput {
		return admin.districtIds.length ? { order: { districtId: { in: admin.districtIds } } } : {};
	}

	async adminList(admin: AuthAdmin, q: { status?: string; limit: number; cursor?: string }) {
		const rows = await this.prisma.ticket.findMany({
			where: {
				...this.adminWhere(admin),
				...(q.status ? { status: q.status as never } : {}),
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: { messages: true, order: { include: { shop: true } } },
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((t) => {
				const { messages: _m, ...rest } = this.view(t, 'ADMIN');
				return rest;
			}),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async adminTicket(admin: AuthAdmin, id: string) {
		return this.view(await this.load({ id, ...this.adminWhere(admin) }), 'ADMIN');
	}

	async adminReply(admin: AuthAdmin, id: string, message: string) {
		const t = await this.load({ id, ...this.adminWhere(admin) });
		if (!OPEN.includes(t.status as 'OPEN'))
			throw AppError.conflict('TICKET_CLOSED', 'This complaint is closed.');
		await this.prisma.$transaction(async (tx) => {
			await tx.ticketMessage.create({
				data: { ticketId: t.id, authorType: 'ADMIN', authorId: admin.id, body: message },
			});
			// Conditional: a complaint closed at the same moment stays closed.
			const moved = await tx.ticket.updateMany({
				where: { id: t.id, status: { in: OPEN } },
				data: { status: 'IN_PROGRESS', assignedAdminId: admin.id },
			});
			if (moved.count !== 1) throw AppError.conflict('TICKET_CLOSED', 'This complaint is closed.');
			await this.outbox.add(tx, {
				aggregateType: 'ticket',
				aggregateId: t.id,
				eventType: 'ticket.message',
				payload: {
					ticketId: t.id,
					orderNo: t.order?.orderNo ?? '',
					from: 'QAREEBGO',
					toUserId: t.openedByUserId,
				},
			});
		});
		return this.adminTicket(admin, id);
	}

	/** Close the complaint: order COMPLETED, optional commission credit to the shop and rider strike. */
	async resolve(admin: AuthAdmin, id: string, body: z.output<typeof resolveTicketBody>) {
		const t = await this.load({ id, ...this.adminWhere(admin) });
		if (!OPEN.includes(t.status as 'OPEN'))
			throw AppError.conflict('TICKET_CLOSED', 'This complaint is closed.');
		const order = t.orderId ? await this.orders.loadAny(t.orderId) : null;
		const delivery = t.orderId
			? await this.prisma.delivery.findUnique({
					where: { orderId: t.orderId },
					select: { riderId: true, id: true },
				})
			: null;
		if (body.riderStrike && !delivery?.riderId)
			throw AppError.unprocessable('NO_RIDER', 'No rider delivered this order.');
		await this.prisma.$transaction(async (tx) => {
			const moved = await tx.ticket.updateMany({
				where: { id: t.id, status: { in: OPEN } },
				data: {
					status: body.outcome,
					resolution: body.resolution,
					resolutionAmountPaisa: body.shopCreditPaisa ? BigInt(body.shopCreditPaisa) : null,
					assignedAdminId: admin.id,
				},
			});
			if (moved.count !== 1)
				throw AppError.conflict('TICKET_CHANGED', 'This complaint just changed. Please reload.');
			await tx.ticketMessage.create({
				data: { ticketId: t.id, authorType: 'ADMIN', authorId: admin.id, body: body.resolution },
			});
			if (order && order.status === 'DISPUTED')
				await this.orders.move(tx, order, 'COMPLETED', 'ADMIN', admin.id, {
					reason: 'COMPLAINT_CLOSED',
				});
			if (body.riderStrike && delivery?.riderId)
				await this.dispatch.strike(tx, delivery.riderId, 'ADMIN', delivery.id);
			// The credit is part of the same decision: posted in the same transaction.
			if (body.shopCreditPaisa > 0 && t.order)
				await this.money.adjust(
					admin,
					t.order.shopId,
					{
						direction: 'CREDIT',
						amountPaisa: body.shopCreditPaisa,
						reason: `Complaint ${t.order.orderNo}: ${body.resolution}`.slice(0, 300),
						ticketId: t.id,
					},
					`ticket-credit:${t.id}`,
					tx,
				);
			await this.outbox.add(tx, {
				aggregateType: 'ticket',
				aggregateId: t.id,
				eventType: 'ticket.resolved',
				payload: {
					ticketId: t.id,
					orderNo: t.order?.orderNo ?? '',
					buyerUserId: t.openedByUserId,
					shopUserId: t.order?.shop.ownerUserId ?? null,
				},
			});
		});
		return this.adminTicket(admin, id);
	}

	/** Staff can hide an unfair or abusive review (never deleted). */
	async hideReview(admin: AuthAdmin, reviewId: string, hidden: boolean) {
		// Staff limited to districts only reach reviews of orders there (T-03).
		const r = await this.prisma.review.findFirst({
			where: {
				id: reviewId,
				...(admin.districtIds.length ? { order: { districtId: { in: admin.districtIds } } } : {}),
			},
		});
		if (!r) throw AppError.notFound('REVIEW_NOT_FOUND');
		await this.prisma.$transaction(async (tx) => {
			await tx.review.update({ where: { id: reviewId }, data: { isHidden: hidden } });
			// Averages count visible reviews only.
			if (r.targetType === 'SHOP')
				await tx.$executeRaw`
					UPDATE shops SET
						rating_count = (SELECT count(*) FROM reviews WHERE target_type = 'SHOP' AND target_id = ${r.targetId}::uuid AND NOT is_hidden),
						rating_avg = coalesce((SELECT round(avg(stars), 1) FROM reviews WHERE target_type = 'SHOP' AND target_id = ${r.targetId}::uuid AND NOT is_hidden), 0)
					WHERE id = ${r.targetId}::uuid`;
			if (r.targetType === 'RIDER')
				await tx.$executeRaw`
					UPDATE rider_profiles SET
						rating_count = (SELECT count(*) FROM reviews WHERE target_type = 'RIDER' AND target_id = ${r.targetId}::uuid AND NOT is_hidden),
						rating_avg = coalesce((SELECT round(avg(stars), 1) FROM reviews WHERE target_type = 'RIDER' AND target_id = ${r.targetId}::uuid AND NOT is_hidden), 0)
					WHERE id = ${r.targetId}::uuid`;
		});
		return { id: reviewId, hidden };
	}
}
