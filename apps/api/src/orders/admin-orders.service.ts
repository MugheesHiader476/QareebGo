/**
 * Staff view of orders (task 3.8; docs/plan/11 Orders): board counts, list with "stuck" flags,
 * detail with the full timeline, and cancel (audited by the AuditInterceptor).
 * "Stuck" = an order sitting in one status longer than the plan's timers allow (08 §1), or one with an
 * open staff alert ("needs action", D-113) while it is still running.
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type AdminOrderDetail, maskPhone, orderMachine, type OrderStatus } from '@qareebgo/shared';
import { StaffAlertsService } from '../alerts/staff-alerts.service.js';
import type { AuthAdmin } from '../auth/auth-context.js';
import { districtWhere, staffDistricts } from '../auth/staff-districts.js';
import { AppError } from '../common/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { TimersService } from '../events/timers.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { OrdersService } from './orders.service.js';
import { MoneyTrailService } from '../money/money-trail.service.js';

/**
 * Minutes in a status after which staff should look (status → limit). PLACED is replaced by
 * `stuckLimits`: the shop reminder time, always before the auto-cancel (D-117).
 */
export const STUCK_AFTER_MINUTES: Partial<Record<OrderStatus, number>> = {
	PLACED: 2,
	CONFIRMED: 75,
	READY_FOR_PICKUP: 45,
	OUT_FOR_DELIVERY: 120,
	DELIVERY_FAILED: 60,
};

/**
 * Stuck limits with the live timers: a silent shop (PLACED) is stuck from the reminder (2 min), and
 * never later than one minute before the shop-response auto-cancel (5 min) — D-117 replaces the old 7.
 */
export function stuckLimits(timers: {
	shopReminderMinutes: number;
	shopResponseMinutes: number;
}): Partial<Record<OrderStatus, number>> {
	return {
		...STUCK_AFTER_MINUTES,
		PLACED: Math.max(1, Math.min(timers.shopReminderMinutes, timers.shopResponseMinutes - 1)),
	};
}

/** Orders still running: where "stuck" and open staff alerts matter. */
const ACTIVE = Object.keys(STUCK_AFTER_MINUTES) as OrderStatus[];

const STATUS_SINCE: Record<OrderStatus, string> = {
	PLACED: 'placed_at',
	CONFIRMED: 'confirmed_at',
	READY_FOR_PICKUP: 'ready_at',
	OUT_FOR_DELIVERY: 'updated_at',
	DELIVERY_FAILED: 'updated_at',
	DELIVERED: 'delivered_at',
	COMPLETED: 'completed_at',
	CANCELLED: 'cancelled_at',
	REJECTED: 'updated_at',
	RETURNED: 'updated_at',
	DISPUTED: 'updated_at',
};

@Injectable()
export class AdminOrdersService implements OnModuleInit {
	constructor(
		private readonly prisma: PrismaService,
		private readonly orders: OrdersService,
		private readonly trail: MoneyTrailService,
		private readonly settings: SettingsService,
		private readonly timers: TimersService,
		private readonly alerts: StaffAlertsService,
	) {}

	onModuleInit(): void {
		// Every 5 minutes with the other timer checks: stuck orders get a lasting alert (bell + email).
		this.timers.registerReconciler('alerts.stuck', () => this.alertStuck());
	}

	private async limits() {
		return stuckLimits(await this.settings.get('order.timers'));
	}

	/** SQL: orders of `status` past their limit (CONFIRMED: prep time + 30 min). */
	private stuckSql(status: string, limit: number, districts: string[] | null) {
		const column = Prisma.raw(STATUS_SINCE[status as OrderStatus]);
		return Prisma.sql`
			status = ${status}::"OrderStatus"
			AND coalesce(${column}, updated_at) < now() - (${status === 'CONFIRMED' ? 0 : limit} * interval '1 minute')
			${status === 'CONFIRMED' ? Prisma.sql`AND confirmed_at < now() - ((coalesce(prep_minutes, 30) + 30) * interval '1 minute')` : Prisma.empty}
			${districts ? Prisma.sql`AND district_id = ANY(${districts}::uuid[])` : Prisma.empty}`;
	}

	/** Raise ORDER_STUCK on every stuck order (already-open alerts are left alone). Returns how many. */
	async alertStuck(): Promise<number> {
		let raised = 0;
		for (const [status, limit] of Object.entries(await this.limits())) {
			const rows = await this.prisma.$queryRaw<{ id: string; district_id: string }[]>`
				SELECT id, district_id FROM orders WHERE ${this.stuckSql(status, limit, null)} LIMIT 500`;
			for (const r of rows)
				if (
					await this.prisma.$transaction((tx) =>
						this.alerts.raise(tx, 'ORDER_STUCK', {
							order: { id: r.id, districtId: r.district_id },
						}),
					)
				)
					raised++;
		}
		return raised;
	}

	private scope(admin: AuthAdmin, districtId?: string): Prisma.OrderWhereInput {
		return districtWhere(staffDistricts(admin, districtId));
	}

	private stuck(
		limits: Partial<Record<OrderStatus, number>>,
		o: {
			status: OrderStatus;
			updatedAt: Date;
			placedAt: Date;
			confirmedAt: Date | null;
			readyAt: Date | null;
			prepMinutes: number | null;
		},
	) {
		const minutes = this.minutesInStatus(o);
		const limit = o.status === 'CONFIRMED' ? (o.prepMinutes ?? 30) + 30 : limits[o.status];
		return { minutes, stuck: limit !== undefined && minutes > limit };
	}

	private minutesInStatus(o: {
		status: OrderStatus;
		updatedAt: Date;
		placedAt: Date;
		confirmedAt: Date | null;
		readyAt: Date | null;
	}) {
		const since =
			o.status === 'PLACED'
				? o.placedAt
				: o.status === 'CONFIRMED'
					? o.confirmedAt
					: o.status === 'READY_FOR_PICKUP'
						? o.readyAt
						: o.updatedAt;
		return Math.floor((Date.now() - (since ?? o.updatedAt).getTime()) / 60_000);
	}

	/** Live board: how many orders are in each status (district-scoped). */
	async counts(admin: AuthAdmin, districtId?: string): Promise<Record<string, number>> {
		const rows = await this.prisma.order.groupBy({
			by: ['status'],
			where: this.scope(admin, districtId),
			_count: { _all: true },
		});
		const counts = Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
		// Stuck orders across the active statuses.
		let stuck = 0;
		const districts = staffDistricts(admin, districtId);
		for (const [status, limit] of Object.entries(await this.limits())) {
			const [row] = await this.prisma.$queryRaw<{ n: bigint }[]>`
				SELECT count(*) AS n FROM orders WHERE ${this.stuckSql(status, limit, districts)}`;
			stuck += Number(row?.n ?? 0);
		}
		// Running orders with an open staff alert (D-113), counted apart so nothing is counted twice.
		const needsAction = await this.prisma.order.count({
			where: {
				...this.scope(admin, districtId),
				status: { in: ACTIVE },
				staffAlerts: { some: { resolvedAt: null } },
			},
		});
		return { ...counts, STUCK: stuck, NEEDS_ACTION: needsAction };
	}

	async list(
		admin: AuthAdmin,
		q: {
			status?: OrderStatus;
			stuck?: 'true' | 'false';
			districtId?: string;
			limit: number;
			cursor?: string;
		},
	) {
		const active = ACTIVE;
		const limits = await this.limits();
		const rows = await this.prisma.order.findMany({
			where: {
				...this.scope(admin, q.districtId),
				...(q.status ? { status: q.status } : q.stuck === 'true' ? { status: { in: active } } : {}),
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: {
				shop: { select: { name: true } },
				district: { select: { nameEn: true } },
				items: { select: { quantity: true } },
				staffAlerts: { where: { resolvedAt: null }, select: { kind: true } },
			},
			orderBy: { id: 'desc' },
			take: q.stuck === 'true' ? 500 : q.limit + 1,
		});
		let items = rows.map((o) => {
			const s = this.stuck(limits, o);
			return {
				id: o.id,
				orderNo: o.orderNo,
				status: o.status,
				shopName: o.shop.name,
				itemsCount: o.items.reduce((n, i) => n + i.quantity, 0),
				totalPaisa: Number(o.totalPaisa),
				placedAt: o.placedAt.toISOString(),
				districtName: o.district.nameEn,
				fulfilment: o.fulfilment,
				minutesInStatus: s.minutes,
				stuck: s.stuck,
				needsAction: active.includes(o.status) ? o.staffAlerts.map((a) => a.kind) : [],
			};
		});
		if (q.stuck === 'true') {
			items = items.filter((i) => i.stuck || i.needsAction.length).slice(0, q.limit);
			return { items, nextCursor: null };
		}
		const page = items.slice(0, q.limit);
		return { items: page, nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null };
	}

	async detail(admin: AuthAdmin, id: string): Promise<AdminOrderDetail> {
		const exists = await this.prisma.order.findFirst({
			where: { id, ...this.scope(admin) },
			select: { id: true },
		});
		if (!exists) throw AppError.notFound('ORDER_NOT_FOUND');
		const o = await this.orders.loadAny(id);
		const district = await this.prisma.district.findUnique({
			where: { id: o.districtId },
			select: { nameEn: true },
		});
		return {
			...this.orders.baseViewFor(o),
			delivery: await this.orders.adminDeliveryFor(o.id),
			buyer: {
				id: o.buyerUserId,
				name: o.buyer.fullName,
				phoneMasked: maskPhone(o.buyer.phoneE164),
			},
			districtName: district?.nameEn ?? '',
			commissionPaisa: Number(o.commissionPaisa),
			vehicleClass: o.vehicleClass,
			distanceM: o.distanceM,
			canCancel: orderMachine.can(o.status, 'CANCELLED', 'ADMIN'),
			timeline: o.events.map((e) => ({
				toStatus: e.toStatus,
				actorType: e.actorType,
				actorId: e.actorId,
				reason: e.reason,
				at: e.createdAt.toISOString(),
			})),
			money: await this.trail.orderTrail(o.id),
			alerts: (ACTIVE as readonly string[]).includes(o.status)
				? (
						await this.prisma.staffAlert.findMany({
							where: { orderId: o.id, resolvedAt: null },
							orderBy: { createdAt: 'asc' },
						})
					).map((a) => ({ kind: a.kind, at: a.createdAt.toISOString() }))
				: [],
		};
	}

	async cancel(admin: AuthAdmin, id: string, body: { reasonCode: string; note: string }) {
		await this.detail(admin, id); // scope check (404 outside the staff member's districts)
		const o = await this.orders.loadAny(id);
		await this.prisma.$transaction((tx) =>
			this.orders.move(tx, o, 'CANCELLED', 'ADMIN', admin.id, {
				reason: body.reasonCode,
				data: { cancelReasonCode: body.reasonCode, cancelledBy: 'ADMIN', cancelNote: body.note },
			}),
		);
		return this.detail(admin, id);
	}
}
