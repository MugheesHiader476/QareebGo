/**
 * Staff view of shops (docs/plan/11 §2 Shops, audit findings API-001 / ADM-002, D-113):
 *  - list and search (name in English or Urdu, or the owner's phone number), limited to the staff
 *    member's districts; a shop outside them is 404 like a missing one;
 *  - detail: status and why, owner account, reliability, unpaid bills, recent orders and reviews;
 *  - pause / restore. A staff pause (source STAFF) stays until staff restore it, even when the owner's
 *    account is restored; a shop stopped with the owner's account (source ACCOUNT) cannot be restored
 *    here while the account is still stopped.
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminShopDetail,
	type AdminShopPage,
	type AdminShopStatusBody,
	type adminShopQuery,
	isShopOpenAt,
	maskPhone,
	normalisePkMobile,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthAdmin } from '../auth/auth-context.js';
import { districtWhere, staffDistricts } from '../auth/staff-districts.js';
import { AppError } from '../common/app-error.js';
import { OutboxService } from '../events/outbox.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShopReliabilityService } from './reliability.service.js';
import { shopHoliday, shopHolidayView } from './shop-access.js';

const NOT_FOUND = () => AppError.notFound('SHOP_NOT_FOUND');
const firstName = (name: string | null) => (name ? (name.trim().split(/\s+/)[0] ?? null) : null);

const listInclude = {
	owner: { select: { fullName: true, phoneE164: true, status: true } },
	district: { select: { nameEn: true } },
	hours: true,
} satisfies Prisma.ShopInclude;
type ListRow = Prisma.ShopGetPayload<{ include: typeof listInclude }>;

@Injectable()
export class AdminShopsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly outbox: OutboxService,
		private readonly reliability: ShopReliabilityService,
	) {}

	private item(r: ListRow, now: Date) {
		return {
			id: r.id,
			name: r.name,
			nameUr: r.nameUr,
			status: r.status,
			suspensionSource: r.suspensionSource,
			isOpenNow:
				r.status === 'ACTIVE' &&
				isShopOpenAt({ isOpen: r.isOpen, hours: r.hours, holiday: shopHoliday(r) }, now),
			districtName: r.district.nameEn,
			ownerName: r.owner.fullName,
			ownerPhoneMasked: maskPhone(r.owner.phoneE164),
			ratingAvg: Number(r.ratingAvg),
			ratingCount: r.ratingCount,
			createdAt: r.createdAt.toISOString(),
		};
	}

	async list(admin: AuthAdmin, q: z.output<typeof adminShopQuery>): Promise<AdminShopPage> {
		const text = q.q?.trim();
		const phone = text ? normalisePkMobile(text) : null;
		const where: Prisma.ShopWhereInput = {
			...districtWhere(staffDistricts(admin, q.districtId)),
			...(q.status ? { status: q.status } : {}),
			...(text
				? phone
					? { owner: { phoneE164: phone } }
					: {
							OR: [
								{ name: { contains: text, mode: 'insensitive' } },
								{ nameUr: { contains: text } },
							],
						}
				: {}),
			...(q.cursor ? { id: { lt: q.cursor } } : {}),
		};
		const rows = await this.prisma.shop.findMany({
			where,
			include: listInclude,
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const now = new Date();
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((r) => this.item(r, now)),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	private async findInScope(admin: AuthAdmin, id: string) {
		const shop = await this.prisma.shop.findFirst({
			where: { id, ...districtWhere(staffDistricts(admin)) },
			include: listInclude,
		});
		if (!shop) throw NOT_FOUND();
		return shop;
	}

	async detail(admin: AuthAdmin, id: string): Promise<AdminShopDetail> {
		const shop = await this.findInScope(admin, id);
		const now = new Date();
		const [check, activeProducts, unpaid, bills, orders, reviews] = await Promise.all([
			this.reliability.check(shop.id),
			this.prisma.product.count({ where: { shopId: shop.id, status: 'ACTIVE', deletedAt: null } }),
			this.prisma.shopBill.aggregate({
				where: { shopId: shop.id, status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] } },
				_count: true,
				_sum: { amountPaisa: true },
			}),
			this.prisma.shopBill.findMany({
				where: { shopId: shop.id },
				orderBy: { periodStart: 'desc' },
				take: 6,
			}),
			this.prisma.order.findMany({
				where: { shopId: shop.id },
				orderBy: { id: 'desc' },
				take: 10,
				select: { id: true, orderNo: true, status: true, totalPaisa: true, placedAt: true },
			}),
			this.prisma.review.findMany({
				where: { targetType: 'SHOP', targetId: shop.id },
				orderBy: { createdAt: 'desc' },
				take: 20,
				include: { author: { select: { fullName: true } } },
			}),
		]);
		return {
			...this.item(shop, now),
			ownerUserId: shop.ownerUserId,
			ownerStatus: shop.owner.status,
			shopType: shop.shopType,
			landmarkText: shop.landmarkText,
			addressText: shop.addressText,
			lat: shop.lat,
			lng: shop.lng,
			isOpen: shop.isOpen,
			suspendedAt: shop.suspendedAt?.toISOString() ?? null,
			suspensionReason: shop.suspensionReason,
			holiday: shopHolidayView(shop, now),
			autoAccept: shop.autoAccept,
			deliveredCount: check.deliveredCount,
			acceptanceRateBps: check.acceptanceRateBps,
			activeProducts,
			unpaidBills: { count: unpaid._count, amountPaisa: Number(unpaid._sum.amountPaisa ?? 0n) },
			recentBills: bills.map((b) => ({
				id: b.id,
				periodStart: b.periodStart.toISOString().slice(0, 10),
				periodEnd: b.periodEnd.toISOString().slice(0, 10),
				amountPaisa: Number(b.amountPaisa),
				status: b.status,
			})),
			recentOrders: orders.map((o) => ({
				id: o.id,
				orderNo: o.orderNo,
				status: o.status,
				totalPaisa: Number(o.totalPaisa),
				placedAt: o.placedAt.toISOString(),
			})),
			reviews: reviews.map((r) => ({
				id: r.id,
				stars: r.stars,
				tags: r.tags,
				comment: r.comment,
				authorFirstName: firstName(r.author.fullName),
				hidden: r.isHidden,
				createdAt: r.createdAt.toISOString(),
			})),
		};
	}

	async setStatus(
		admin: AuthAdmin,
		id: string,
		body: AdminShopStatusBody,
	): Promise<AdminShopDetail> {
		const shop = await this.findInScope(admin, id);
		const reason = body.reason.trim();
		if (body.status === 'SUSPENDED') {
			if (shop.status !== 'ACTIVE' && shop.status !== 'SUSPENDED')
				throw AppError.conflict('SHOP_NOT_APPROVED', 'Only an approved shop can be paused.');
			if (shop.status === 'SUSPENDED' && shop.suspensionSource === 'STAFF')
				throw AppError.conflict('SHOP_ALREADY_PAUSED', 'This shop is already paused by staff.');
		} else {
			if (shop.status !== 'SUSPENDED')
				throw AppError.conflict('SHOP_NOT_PAUSED', 'This shop is not paused.');
			if (shop.owner.status !== 'ACTIVE')
				throw AppError.conflict(
					'ACCOUNT_NOT_ACTIVE',
					'The owner’s account is suspended or banned. Restore the account under Users first.',
				);
		}
		await this.prisma.$transaction(async (tx) => {
			// Conditional on the status we read, so a parallel change gives 409 instead of a lost update.
			const moved = await tx.shop.updateMany({
				where: { id: shop.id, status: shop.status, suspensionSource: shop.suspensionSource },
				data:
					body.status === 'SUSPENDED'
						? {
								status: 'SUSPENDED',
								// Staff decided: it now stays paused until staff restore it (D-113).
								suspensionSource: 'STAFF',
								suspendedAt: shop.suspendedAt ?? new Date(),
								suspensionReason: reason,
							}
						: {
								status: 'ACTIVE',
								suspensionSource: null,
								suspendedAt: null,
								suspensionReason: null,
							},
			});
			if (moved.count !== 1)
				throw AppError.conflict('SHOP_CHANGED', 'This shop just changed. Please refresh.');
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: body.status === 'SUSPENDED' ? 'shop.suspended' : 'shop.restored',
				payload: { shopId: shop.id, userId: shop.ownerUserId, source: 'STAFF' },
			});
		});
		return this.detail(admin, id);
	}
}
