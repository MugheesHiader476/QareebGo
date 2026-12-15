/**
 * Orders (tasks 3.3, 3.4; docs/plan/02 §4.1, 08 §1).
 *
 *  - Quote: priced on the server, kept 10 minutes in Redis for this buyer.
 *  - Place: Idempotency-Key → one order per key; inside ONE transaction the order is re-priced,
 *    tracked stock is taken with a guarded decrement (no overselling), commission is snapshotted
 *    per item, and the order + first order_event + outbox event are written together.
 *  - Every status change goes through the shared order state machine and writes order_events +
 *    an outbox event in the same transaction (CLAUDE.md rule 3). Stock comes back on
 *    REJECTED / CANCELLED / RETURNED.
 */
import { resolveStaffAlerts, StaffAlertsService } from '../alerts/staff-alerts.service.js';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	type Actor,
	AUTO_ACCEPT_RULES,
	isOnHolidayAt,
	LOW_STOCK_AT,
	formatPKR,
	ORDER_STATUSES_RESTORING_STOCK,
	orderMachine,
	type OrderStatus,
	type OrderView,
	type ShopAgainView,
	type QuoteBody,
	type QuoteResponse,
	type ShopOrderView,
	type AdminDeliveryView,
	type BuyerDeliveryView,
	type ShopDeliveryView,
	type SizeClass,
	type StaffAlertKind,
	maskPhone,
} from '@qareebgo/shared';
import { createHash } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import type { AuthUser } from '../auth/auth-context.js';
import { requireAccountType } from '../auth/account-type.js';
import { chatUnread } from '../chat/chat.service.js';
import { AppError } from '../common/app-error.js';
import { decrypt, encrypt, randomDigits, safeEqual } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from '../events/outbox.service.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { StorageService } from '../files/storage.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { findMyShop, shopHoliday } from '../shops/shop-access.js';
import { type Priced, PricingService } from './pricing.service.js';

const QUOTE_SECONDS = 600;
const quoteKey = (id: string) => `quote:${id}`;
const PLACE_ROUTE = 'POST /orders';
const MAX_CODE_TRIES = 5;

/** Outbox event name per new status. */
const EVENT_FOR: Partial<Record<OrderStatus, string>> = {
	CONFIRMED: 'order.confirmed',
	REJECTED: 'order.rejected',
	CANCELLED: 'order.cancelled',
	READY_FOR_PICKUP: 'order.ready',
	OUT_FOR_DELIVERY: 'order.out_for_delivery',
	DELIVERED: 'order.delivered',
	DELIVERY_FAILED: 'order.delivery_failed',
	RETURNED: 'order.returned',
	COMPLETED: 'order.completed',
};
/** Statuses in which the buyer may still see/use the shop's and buyer's phone numbers. */
const ACTIVE: readonly OrderStatus[] = [
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERY_FAILED',
];
const TIMESTAMP_FOR: Partial<Record<OrderStatus, string>> = {
	CONFIRMED: 'confirmedAt',
	READY_FOR_PICKUP: 'readyAt',
	DELIVERED: 'deliveredAt',
	COMPLETED: 'completedAt',
	CANCELLED: 'cancelledAt',
};

type StoredQuote = {
	buyerId: string;
	input: { shopId: string; items: { productId: string; quantity: number }[]; addressId: string };
	totalPaisa: number;
	lines: { productId: string; unitPricePaisa: number; quantity: number }[];
};

type OrderRow = Prisma.OrderGetPayload<{
	include: { items: true; events: true; shop: true; buyer: true };
}>;

export type ShopAction = ShopOrderView['actions'][number];

/**
 * The delivery module plugs its views in here (it depends on orders, not the other way round),
 * like TimersService handlers: `orders.useDeliveryViews(this)` in its onModuleInit.
 */
export interface DeliveryViewProvider {
	forBuyer(orderId: string): Promise<BuyerDeliveryView | null>;
	forShop(orderId: string): Promise<ShopDeliveryView | null>;
	forAdmin(orderId: string): Promise<AdminDeliveryView | null>;
	/** Called inside the self-delivery transaction: ends a failed search, or refuses while a rider is busy. */
	beforeSelfDelivery(tx: Db, orderId: string): Promise<void>;
}
/** A delivery in one of these states still has (or is looking for) a rider. */
const DELIVERY_LIVE = [
	'SEARCHING',
	'ASSIGNED',
	'AT_PICKUP',
	'PICKED_UP',
	'AT_DROP',
	'FAILED',
	'RETURNING',
];

/** Orders a stopped shop owner had not handed over yet: cancelled at once (D-113). */
const OWNER_CANCELS = ['PLACED', 'CONFIRMED', 'READY_FOR_PICKUP'] as const;
/** Orders already out or coming back: a staff alert, staff finish them (D-113). */
const OWNER_ALERTS = ['OUT_FOR_DELIVERY', 'DELIVERY_FAILED'] as const;

@Injectable()
export class OrdersService implements OnModuleInit {
	private readonly logger = new Logger('Orders');
	private deliveryViews: DeliveryViewProvider | null = null;

	useDeliveryViews(provider: DeliveryViewProvider): void {
		this.deliveryViews = provider;
	}

	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly pricing: PricingService,
		private readonly outbox: OutboxService,
		private readonly timers: TimersService,
		private readonly settings: SettingsService,
		private readonly storage: StorageService,
		private readonly alerts: StaffAlertsService,
	) {}

	// ───────────────────────────── timers (run in the worker) ─────────────────────────────

	onModuleInit(): void {
		this.timers.handle('order.shop-reminder', (job) => this.onShopReminder(job));
		this.timers.handle('order.shop-timeout', (job) => this.onShopTimeout(job));
		this.timers.handle('order.complete', (job) => this.onComplete(job));
		this.timers.registerReconciler('orders', () => this.reconcileTimers());
	}

	private async scheduleShopTimers(orderId: string, placedAt: Date) {
		const cfg = await this.settings.get('order.timers');
		await this.timers.schedule(
			{ timer: 'order.shop-reminder', entityId: orderId, version: 1 },
			new Date(placedAt.getTime() + cfg.shopReminderMinutes * 60_000),
		);
		await this.timers.schedule(
			{ timer: 'order.shop-timeout', entityId: orderId, version: 1 },
			new Date(placedAt.getTime() + cfg.shopResponseMinutes * 60_000),
		);
	}

	private async onShopReminder(job: TimerJob) {
		await this.prisma.$transaction(async (tx) => {
			const order = await tx.order.findUnique({ where: { id: job.entityId } });
			if (order?.status !== 'PLACED') return;
			await this.outbox.add(tx, {
				aggregateType: 'order',
				aggregateId: order.id,
				eventType: 'order.reminder',
				payload: this.payload(order, 'PLACED', 'SYSTEM'),
			});
			// A shop silent this long is stuck (D-117): staff see it before the auto-cancel.
			await this.alerts.raise(tx, 'ORDER_STUCK', { order });
		});
	}

	/** Shop did not answer in time → auto-cancel (counts against the shop's acceptance rate). */
	private async onShopTimeout(job: TimerJob) {
		const order = await this.prisma.order.findUnique({ where: { id: job.entityId } });
		if (order?.status !== 'PLACED') return;
		await this.prisma.$transaction((tx) =>
			this.move(tx, order, 'CANCELLED', 'SYSTEM', null, {
				reason: 'SHOP_TIMEOUT',
				data: { cancelReasonCode: 'SHOP_TIMEOUT', cancelledBy: 'SYSTEM' },
			}),
		);
	}

	private async onComplete(job: TimerJob) {
		const order = await this.prisma.order.findUnique({ where: { id: job.entityId } });
		if (order?.status !== 'DELIVERED') return;
		const openTickets = await this.prisma.ticket.count({
			where: { orderId: order.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
		});
		if (openTickets) return;
		await this.prisma.$transaction((tx) => this.move(tx, order, 'COMPLETED', 'SYSTEM', null));
	}

	/** Re-creates timers from the database (lost Redis jobs; docs/plan/14 §5). */
	async reconcileTimers(): Promise<number> {
		let count = 0;
		const placed = await this.prisma.order.findMany({
			where: { status: 'PLACED' },
			select: { id: true, placedAt: true },
		});
		for (const o of placed) {
			await this.scheduleShopTimers(o.id, o.placedAt);
			count += 2;
		}
		const delivered = await this.prisma.order.findMany({
			where: { status: 'DELIVERED' },
			select: { id: true, deliveredAt: true },
		});
		for (const o of delivered) {
			await this.timers.schedule(
				{ timer: 'order.complete', entityId: o.id, version: 1 },
				new Date((o.deliveredAt ?? new Date()).getTime() + 24 * 3_600_000),
			);
			count += 1;
		}
		return count;
	}

	// ───────────────────────────── checkout ─────────────────────────────

	async quote(user: AuthUser, body: QuoteBody): Promise<QuoteResponse> {
		requireAccountType(user, 'BUYER');
		const priced = await this.pricing.price(this.prisma, user.id, body);
		const quoteId = uuidv7();
		const stored: StoredQuote = {
			buyerId: user.id,
			input: { shopId: body.shopId, items: body.items, addressId: body.addressId },
			totalPaisa: priced.totalPaisa,
			lines: priced.lines.map((l) => ({
				productId: l.productId,
				unitPricePaisa: l.unitPricePaisa,
				quantity: l.quantity,
			})),
		};
		await this.redis.client.set(quoteKey(quoteId), JSON.stringify(stored), 'EX', QUOTE_SECONDS);
		const { shopRow: _s, address: _a, commission: _c, ...view } = priced;
		return {
			...view,
			quoteId,
			expiresAt: new Date(Date.now() + QUOTE_SECONDS * 1000).toISOString(),
			lines: priced.lines.map(
				({ categoryId: _1, sizeClass: _2, stockMode: _3, weightGrams: _4, ...line }) => line,
			),
		};
	}

	/**
	 * Places the order. Same Idempotency-Key → same order (a double tap never makes two orders).
	 * A different body with a reused key → 422; a parallel duplicate → 409 (retry shortly).
	 */
	async place(
		user: AuthUser,
		key: string,
		body: { quoteId: string; note?: string },
	): Promise<OrderView> {
		requireAccountType(user, 'BUYER');
		const requestHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
		const existing = await this.prisma.idempotencyKey.findUnique({
			where: { userId_route_key: { userId: user.id, route: PLACE_ROUTE, key } },
		});
		if (existing) return this.replay(user, existing.requestHash, requestHash, existing.response);
		try {
			await this.prisma.idempotencyKey.create({
				data: { userId: user.id, route: PLACE_ROUTE, key, requestHash },
			});
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
				const again = await this.prisma.idempotencyKey.findUnique({
					where: { userId_route_key: { userId: user.id, route: PLACE_ROUTE, key } },
				});
				return this.replay(user, again?.requestHash ?? '', requestHash, again?.response ?? null);
			}
			throw error;
		}
		try {
			const orderId = await this.placeOnce(user, key, body);
			await this.prisma.idempotencyKey.update({
				where: { userId_route_key: { userId: user.id, route: PLACE_ROUTE, key } },
				data: { response: { orderId }, statusCode: 201 },
			});
			return this.buyerView(user, orderId);
		} catch (error) {
			// Failed attempts free the key so the same tap can be retried after fixing the basket.
			await this.prisma.idempotencyKey
				.delete({ where: { userId_route_key: { userId: user.id, route: PLACE_ROUTE, key } } })
				.catch(() => undefined);
			throw error;
		}
	}

	private async replay(
		user: AuthUser,
		storedHash: string,
		requestHash: string,
		response: unknown,
	): Promise<OrderView> {
		if (storedHash !== requestHash)
			throw AppError.unprocessable(
				'IDEMPOTENCY_KEY_REUSED',
				'This request key was already used for a different order.',
			);
		const orderId = (response as { orderId?: string } | null)?.orderId;
		if (!orderId)
			throw AppError.conflict(
				'REQUEST_IN_PROGRESS',
				'Your order is being placed. Please wait a moment.',
			);
		return this.buyerView(user, orderId);
	}

	private async placeOnce(
		user: AuthUser,
		key: string,
		body: { quoteId: string; note?: string },
	): Promise<string> {
		const raw = await this.redis.client.get(quoteKey(body.quoteId));
		const quote = raw ? (JSON.parse(raw) as StoredQuote) : null;
		if (!quote || quote.buyerId !== user.id)
			throw AppError.conflict(
				'QUOTE_EXPIRED',
				'Prices may have changed. Please check your basket again.',
			);

		const placedAt = new Date();
		const order = await this.prisma.$transaction(async (tx) => {
			const priced = await this.pricing.price(tx, user.id, quote.input, placedAt);
			const changed =
				priced.totalPaisa !== quote.totalPaisa ||
				priced.lines.some(
					(l, i) =>
						l.unitPricePaisa !== quote.lines[i]?.unitPricePaisa ||
						l.quantity !== quote.lines[i]?.quantity,
				);
			// Items that sold out since the quote are OUT_OF_STOCK, whichever check sees it first (a buyer who
			// lost a race for the last item must always get the same answer).
			if (priced.problems.length === 1 && priced.problems[0] === 'ITEMS_UNAVAILABLE')
				throw AppError.conflict(
					'OUT_OF_STOCK',
					'Some items just sold out. Please check your basket again.',
				);
			if (!priced.canOrder)
				throw AppError.conflict('ORDER_NOT_ALLOWED', 'This order cannot be placed right now.', {
					problems: priced.problems,
				});
			if (changed)
				throw AppError.conflict('QUOTE_CHANGED', 'Prices changed. Please check your basket again.');
			await this.takeStock(tx, priced);

			const [seq] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('order_no_seq') AS n`;
			const orderNo = `QG-${String(seq?.n ?? 0).padStart(6, '0')}`;
			const code = randomDigits(4);
			const fulfilment =
				priced.shopRow.deliveryMode === 'SELF' ? 'SHOP_DELIVERY' : 'PLATFORM_DELIVERY';
			const created = await tx.order.create({
				data: {
					orderNo,
					buyerUserId: user.id,
					shopId: priced.shopRow.id,
					districtId: priced.shopRow.districtId,
					status: 'PLACED',
					addressSnapshot: {
						landmarkText: priced.address.landmarkText,
						areaName: priced.address.areaName,
						contactPhone: priced.address.contactPhone,
					},
					deliveryLat: priced.address.lat,
					deliveryLng: priced.address.lng,
					fulfilment,
					itemsSubtotalPaisa: BigInt(priced.itemsSubtotalPaisa),
					deliveryFeePaisa: BigInt(priced.deliveryFeePaisa),
					serviceFeePaisa: BigInt(priced.serviceFeePaisa),
					totalPaisa: BigInt(priced.totalPaisa),
					commissionPaisa: BigInt(priced.commission.total),
					paymentMethod: 'COD',
					buyerNote: body.note ?? null,
					idempotencyKey: key,
					placedAt,
					vehicleClass: priced.vehicleClass,
					distanceM: priced.distanceM,
					deliveryCodeEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, code),
					items: {
						create: priced.lines.map((l, i) => ({
							productId: l.productId,
							nameSnapshot: l.name,
							unitLabelSnapshot: l.unitLabel,
							imageSnapshot: l.thumbUrl,
							unitPricePaisa: BigInt(l.unitPricePaisa),
							quantity: l.quantity,
							lineTotalPaisa: BigInt(l.lineTotalPaisa),
							commissionBps: priced.commission.lines[i]?.rateBps ?? 0,
							commissionPaisa: BigInt(priced.commission.lines[i]?.commission ?? 0),
							commissionRuleId: priced.commission.lines[i]?.ruleId ?? null,
							sizeClass: l.sizeClass,
						})),
					},
				},
			});
			await tx.orderEvent.create({
				data: {
					orderId: created.id,
					fromStatus: null,
					toStatus: 'PLACED',
					actorType: 'BUYER',
					actorId: user.id,
				},
			});
			await this.outbox.add(tx, {
				aggregateType: 'order',
				aggregateId: created.id,
				eventType: 'order.placed',
				payload: {
					...this.payload(created, 'PLACED', 'BUYER'),
					itemsCount: priced.lines.reduce((n, l) => n + l.quantity, 0),
					autoAccepted: priced.shopRow.autoAccept,
				},
			});
			// Auto-accept (D-095): a proven shop's order is accepted in the same transaction, through
			// the state machine as the system. Stock was taken above, so nothing unavailable is accepted.
			if (priced.shopRow.autoAccept)
				await this.move(tx, created, 'CONFIRMED', 'SYSTEM', null, {
					reason: 'AUTO_ACCEPT',
					data: { prepMinutes: AUTO_ACCEPT_RULES.prepMinutes },
					meta: { autoAccept: true, prepMinutes: AUTO_ACCEPT_RULES.prepMinutes },
				});
			return { ...created, autoAccepted: priced.shopRow.autoAccept };
		});
		await this.redis.client.del(quoteKey(body.quoteId));
		if (order.autoAccepted) return order.id; // no answer timers: already accepted
		await this.scheduleShopTimers(order.id, placedAt).catch((error: unknown) =>
			// The reconciler re-creates timers that failed to schedule.
			this.logger.warn(
				{ error: (error as Error).name, orderId: order.id },
				'Could not schedule order timers',
			),
		);
		return order.id;
	}

	/**
	 * Tracked stock: guarded decrement, so two buyers can never both get the last item. When an order takes a
	 * product down to LOW_STOCK_AT or less (from above it), the shop is told; again when it sells out (D-105).
	 */
	private async takeStock(tx: Db, priced: Priced) {
		for (const line of priced.lines) {
			if (line.stockMode !== 'TRACKED') continue;
			const [taken] = await tx.$queryRaw<{ stock_qty: number }[]>`
				UPDATE products SET stock_qty = stock_qty - ${line.quantity},
				       in_stock = (stock_qty - ${line.quantity}) > 0, updated_at = now()
				WHERE id = ${line.productId}::uuid AND stock_mode = 'TRACKED' AND stock_qty >= ${line.quantity}
				RETURNING stock_qty`;
			if (!taken)
				throw AppError.conflict(
					'OUT_OF_STOCK',
					'Some items just sold out. Please check your basket again.',
					{
						productId: line.productId,
					},
				);
			const left = taken.stock_qty;
			// Once when it gets low, and once more when the last one sells.
			if (left === 0 || (left <= LOW_STOCK_AT && left + line.quantity > LOW_STOCK_AT))
				await this.outbox.add(tx, {
					aggregateType: 'product',
					aggregateId: line.productId,
					eventType: 'product.low_stock',
					payload: {
						shopId: priced.shopRow.id,
						productId: line.productId,
						name: line.name,
						left,
					},
				});
		}
	}

	private async restoreStock(tx: Db, orderId: string) {
		const items = await tx.orderItem.findMany({ where: { orderId } });
		for (const item of items) {
			await tx.$executeRaw`
				UPDATE products SET stock_qty = stock_qty + ${item.quantity}, in_stock = true, updated_at = now()
				WHERE id = ${item.productId}::uuid AND stock_mode = 'TRACKED'`;
		}
	}

	// ───────────────────────────── status changes ─────────────────────────────

	private payload(
		order: { id: string; orderNo: string; shopId: string; buyerUserId: string; totalPaisa: bigint },
		status: OrderStatus,
		actor: Actor,
		reason?: string | null,
	) {
		return {
			orderId: order.id,
			orderNo: order.orderNo,
			shopId: order.shopId,
			buyerUserId: order.buyerUserId,
			status,
			actor,
			reason: reason ?? null,
			totalPaisa: Number(order.totalPaisa),
		};
	}

	/**
	 * The ONLY way an order changes status: state machine check, conditional update (a parallel
	 * change → 409), order_event + outbox event, stock back when the order ends early.
	 */
	async move(
		tx: Db,
		order: {
			id: string;
			status: OrderStatus;
			orderNo: string;
			shopId: string;
			buyerUserId: string;
			totalPaisa: bigint;
		},
		to: OrderStatus,
		actor: Actor,
		actorId: string | null,
		opts: {
			reason?: string;
			data?: Prisma.OrderUpdateManyMutationInput;
			meta?: Record<string, unknown>;
		} = {},
	): Promise<void> {
		if (!orderMachine.can(order.status, to, actor))
			throw AppError.conflict(
				'ORDER_NOT_ALLOWED',
				'This step is not possible for this order now.',
				{
					status: order.status,
				},
			);
		const stamp = TIMESTAMP_FOR[to];
		const moved = await tx.order.updateMany({
			where: { id: order.id, status: order.status },
			data: { ...opts.data, status: to, ...(stamp ? { [stamp]: new Date() } : {}) },
		});
		if (moved.count !== 1)
			throw AppError.conflict('ORDER_CHANGED', 'This order just changed. Please refresh.');
		await tx.orderEvent.create({
			data: {
				orderId: order.id,
				fromStatus: order.status,
				toStatus: to,
				actorType: actor,
				actorId,
				reason: opts.reason ?? null,
				meta: (opts.meta as object | undefined) ?? undefined,
			},
		});
		const eventType = EVENT_FOR[to];
		if (eventType)
			await this.outbox.add(tx, {
				aggregateType: 'order',
				aggregateId: order.id,
				eventType,
				payload: this.payload(order, to, actor, opts.reason),
			});
		// The order moved on: "not seen" and "stuck" no longer apply (raised again if it sticks later).
		await resolveStaffAlerts(tx, order.id, ['SHOP_NOT_ACKNOWLEDGED', 'ORDER_STUCK']);
		if ((ORDER_STATUSES_RESTORING_STOCK as readonly string[]).includes(to))
			await this.restoreStock(tx, order.id);
	}

	/**
	 * Raise a staff alert on an order (D-113). One row per kind and order: raising it again reopens a
	 * resolved one. Safe inside a transaction (no failing insert) and safe to run twice.
	 */
	async raiseAlert(tx: Db, kind: StaffAlertKind, order: { id: string; districtId: string }) {
		await this.alerts.raise(tx, kind, { order: { id: order.id, districtId: order.districtId } });
	}

	/**
	 * The shop owner's account was suspended or banned (D-113): they can no longer log in, so nothing
	 * they still had to do can happen. In the caller's transaction, every order the shop has not handed
	 * over yet (placed, accepted, packed) is cancelled through the state machine as SHOP_UNAVAILABLE
	 * (order_event + outbox + stock back; the buyer is told why, the worker cancels any rider job), and
	 * every order already out or coming back gets a staff alert — staff must finish those by hand.
	 */
	async stopForOwner(
		tx: Db,
		shopId: string,
		adminId: string,
		note: string,
	): Promise<{ cancelled: number; alerted: number }> {
		const open = await tx.order.findMany({
			where: { shopId, status: { in: [...OWNER_CANCELS, ...OWNER_ALERTS] } },
			select: {
				id: true,
				status: true,
				orderNo: true,
				shopId: true,
				buyerUserId: true,
				totalPaisa: true,
				districtId: true,
			},
		});
		let cancelled = 0;
		let alerted = 0;
		for (const order of open) {
			if ((OWNER_CANCELS as readonly string[]).includes(order.status)) {
				await this.move(tx, order, 'CANCELLED', 'ADMIN', adminId, {
					reason: 'SHOP_UNAVAILABLE',
					data: { cancelReasonCode: 'SHOP_UNAVAILABLE', cancelledBy: 'ADMIN', cancelNote: note },
				});
				cancelled += 1;
			} else {
				await this.raiseAlert(tx, 'SHOP_OWNER_STOPPED', order);
				alerted += 1;
			}
		}
		return { cancelled, alerted };
	}

	// ───────────────────────────── buyer ─────────────────────────────

	private async loadOrder(
		where: Prisma.OrderWhereInput,
		code = 'ORDER_NOT_FOUND',
	): Promise<OrderRow> {
		const order = await this.prisma.order.findFirst({
			where,
			include: { items: true, events: { orderBy: { createdAt: 'asc' } }, shop: true, buyer: true },
		});
		if (!order) throw AppError.notFound(code);
		return order;
	}

	async buyerList(user: AuthUser, q: { limit: number; cursor?: string }) {
		const rows = await this.prisma.order.findMany({
			where: { buyerUserId: user.id, ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
			include: { shop: { select: { name: true } }, items: { select: { quantity: true } } },
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((o) => ({
				id: o.id,
				orderNo: o.orderNo,
				status: o.status,
				shopName: o.shop.name,
				itemsCount: o.items.reduce((n, i) => n + i.quantity, 0),
				totalPaisa: Number(o.totalPaisa),
				placedAt: o.placedAt.toISOString(),
			})),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	/**
	 * "Shop again" (doc 18 §2.7): the buyer's last delivered order, with only the products that can be bought
	 * now, at today's prices; quantities are capped by tracked stock. Null when there is nothing to reorder.
	 */
	async shopAgain(user: AuthUser): Promise<ShopAgainView> {
		const o = await this.prisma.order.findFirst({
			where: { buyerUserId: user.id, status: { in: ['DELIVERED', 'COMPLETED'] } },
			orderBy: { id: 'desc' },
			include: {
				items: { select: { productId: true, quantity: true } },
				shop: {
					select: {
						id: true,
						name: true,
						nameUr: true,
						status: true,
						holidayFrom: true,
						holidayTo: true,
					},
				},
			},
		});
		if (!o || o.shop.status !== 'ACTIVE') return { last: null };
		// A shop on holiday refuses checkout (D-098), so offering its basket would only end in an error.
		if (isOnHolidayAt(shopHoliday(o.shop), new Date())) return { last: null };
		const products = await this.prisma.product.findMany({
			where: {
				id: { in: o.items.map((i) => i.productId) },
				shopId: o.shopId,
				status: 'ACTIVE',
				deletedAt: null,
				inStock: true,
			},
			include: { images: { orderBy: { sortOrder: 'asc' }, take: 1, include: { file: true } } },
		});
		const byId = new Map(products.map((p) => [p.id, p]));
		const items = o.items.flatMap((i) => {
			const p = byId.get(i.productId);
			if (!p) return [];
			const limit = p.stockMode === 'TRACKED' && p.stockQty !== null ? p.stockQty : i.quantity;
			const quantity = Math.min(i.quantity, limit);
			if (quantity < 1) return [];
			const file = p.images[0]?.file;
			const variants = (file?.variants as Record<string, string> | null) ?? {};
			return [
				{
					productId: p.id,
					name: p.name,
					nameUr: p.nameUr,
					unitLabel: p.unitLabel,
					pricePaisa: Number(p.pricePaisa),
					thumbUrl:
						file && file.status === 'READY' && file.bucket === 'public'
							? this.storage.publicUrl(variants.medium ?? file.key)
							: null,
					quantity,
				},
			];
		});
		if (items.length === 0) return { last: null };
		return {
			last: {
				orderId: o.id,
				orderNo: o.orderNo,
				deliveredAt: (o.deliveredAt ?? o.placedAt).toISOString(),
				shop: { id: o.shop.id, name: o.shop.name, nameUr: o.shop.nameUr },
				items,
				missingCount: o.items.length - items.length,
			},
		};
	}

	async buyerView(user: AuthUser, orderId: string): Promise<OrderView> {
		const o = await this.loadOrder({ id: orderId, buyerUserId: user.id });
		// Shop self-delivery: the code shows once packed. Rider delivery: only after pickup (08 §6),
		// so it is not shared with a rider early.
		const showCode =
			o.status === 'OUT_FOR_DELIVERY' ||
			(o.status === 'READY_FOR_PICKUP' && o.fulfilment === 'SHOP_DELIVERY');
		return {
			...this.baseView(o),
			chatUnread: await chatUnread(this.prisma, o.id, 'BUYER'),
			delivery:
				o.fulfilment === 'PLATFORM_DELIVERY' ? await this.deliveryOf('forBuyer', o.id) : null,
			deliveryCode:
				showCode && o.deliveryCodeEnc
					? decrypt(this.env.DATA_ENCRYPTION_KEY, o.deliveryCodeEnc)
					: null,
			canCancel: orderMachine.can(o.status, 'CANCELLED', 'BUYER'),
		};
	}

	async buyerCancel(user: AuthUser, orderId: string, reasonCode: string): Promise<OrderView> {
		const o = await this.loadOrder({ id: orderId, buyerUserId: user.id });
		await this.prisma.$transaction((tx) =>
			this.move(tx, o, 'CANCELLED', 'BUYER', user.id, {
				reason: reasonCode,
				data: { cancelReasonCode: reasonCode, cancelledBy: 'BUYER' },
			}),
		);
		return this.buyerView(user, orderId);
	}

	private async deliveryOf<K extends 'forBuyer' | 'forShop' | 'forAdmin'>(
		kind: K,
		orderId: string,
	): Promise<Awaited<ReturnType<DeliveryViewProvider[K]>> | null> {
		if (!this.deliveryViews) return null;
		return (await this.deliveryViews[kind](orderId)) as Awaited<
			ReturnType<DeliveryViewProvider[K]>
		>;
	}

	private baseView(o: OrderRow): Omit<OrderView, 'deliveryCode' | 'canCancel' | 'delivery'> {
		const address = o.addressSnapshot as { landmarkText?: string; areaName?: string | null };
		return {
			id: o.id,
			orderNo: o.orderNo,
			status: o.status,
			fulfilment: o.fulfilment,
			shop: {
				id: o.shopId,
				name: o.shop.name,
				nameUr: o.shop.nameUr,
				phone: ACTIVE.includes(o.status) ? o.shop.phonePublic : null,
			},
			items: o.items.map((i) => ({
				productId: i.productId,
				name: i.nameSnapshot,
				unitLabel: i.unitLabelSnapshot,
				imageUrl: i.imageSnapshot,
				unitPricePaisa: Number(i.unitPricePaisa),
				quantity: i.quantity,
				lineTotalPaisa: Number(i.lineTotalPaisa),
			})),
			itemsSubtotalPaisa: Number(o.itemsSubtotalPaisa),
			deliveryFeePaisa: Number(o.deliveryFeePaisa),
			serviceFeePaisa: Number(o.serviceFeePaisa),
			totalPaisa: Number(o.totalPaisa),
			paymentMethod: 'COD',
			paymentStatus: o.paymentStatus,
			note: o.buyerNote,
			addressText: [address.landmarkText, address.areaName].filter(Boolean).join(', '),
			prepMinutes: o.prepMinutes,
			cancelReasonCode: o.cancelReasonCode,
			placedAt: o.placedAt.toISOString(),
			timeline: o.events.map((e) => ({
				toStatus: e.toStatus,
				actorType: e.actorType,
				reason: e.reason,
				at: e.createdAt.toISOString(),
			})),
		};
	}

	// ───────────────────────────── shop ─────────────────────────────

	private async myShopOrder(user: AuthUser, orderId: string) {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('ORDER_NOT_FOUND');
		const order = await this.loadOrder({ id: orderId, shopId: shop.id });
		return { shop, order };
	}

	private shopActions(o: OrderRow, delivery: ShopDeliveryView | null): ShopAction[] {
		const can = (to: OrderStatus) => orderMachine.can(o.status, to, 'SHOP');
		const riderBusy = delivery !== null && DELIVERY_LIVE.includes(delivery.status);
		const actions: ShopAction[] = [];
		if (o.status === 'PLACED') actions.push('accept', 'reject');
		if (o.status === 'CONFIRMED') actions.push('ready', 'cancel');
		// A rider can be requested while packing or once packed (pickup needs "Packed" first).
		if (
			(o.status === 'CONFIRMED' || o.status === 'READY_FOR_PICKUP') &&
			(delivery === null || delivery.status === 'CANCELLED')
		)
			actions.push('request_rider');
		if (o.status === 'READY_FOR_PICKUP' && can('OUT_FOR_DELIVERY') && !riderBusy)
			actions.push('self_deliver');
		if (o.status === 'OUT_FOR_DELIVERY' && o.fulfilment === 'SHOP_DELIVERY')
			actions.push('delivered', 'failed');
		if (o.status === 'DELIVERY_FAILED' && o.fulfilment === 'SHOP_DELIVERY')
			actions.push('returned');
		return actions;
	}

	/** Suggested parcel for the "Request rider" sheet, from the vehicle the order needs. */
	private parcel(o: OrderRow) {
		const size: Record<string, SizeClass> = { BIKE: 'M', RICKSHAW: 'L', PICKUP: 'XL' };
		return {
			sizeClass: size[o.vehicleClass ?? 'BIKE'] ?? 'M',
			estWeightKg: null,
			itemsValuePaisa: Number(o.itemsSubtotalPaisa),
		};
	}

	async shopView(o: OrderRow): Promise<ShopOrderView> {
		const cfg = await this.settings.get('order.timers');
		const address = o.addressSnapshot as { areaName?: string | null; contactPhone?: string | null };
		const respondBy = o.placedAt.getTime() + cfg.shopResponseMinutes * 60_000;
		const { shop: _shop, ...base } = this.baseView(o);
		const delivery = await this.deliveryOf('forShop', o.id);
		return {
			...base,
			delivery,
			parcel: this.parcel(o),
			buyer: {
				firstName: (o.buyer.fullName ?? '').split(' ')[0] || '—',
				phone: ACTIVE.includes(o.status) ? (address.contactPhone ?? o.buyer.phoneE164) : null,
				areaName: address.areaName ?? null,
			},
			distanceM: o.distanceM,
			vehicleClass: o.vehicleClass,
			respondWithinSec:
				o.status === 'PLACED' ? Math.max(0, Math.round((respondBy - Date.now()) / 1000)) : null,
			actions: this.shopActions(o, delivery),
		};
	}

	async shopList(
		user: AuthUser,
		q: { tab: 'new' | 'preparing' | 'ready' | 'out' | 'done'; limit: number; cursor?: string },
	) {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		const statuses: Record<typeof q.tab, OrderStatus[]> = {
			new: ['PLACED'],
			preparing: ['CONFIRMED'],
			ready: ['READY_FOR_PICKUP'],
			out: ['OUT_FOR_DELIVERY', 'DELIVERY_FAILED'],
			done: ['DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED', 'RETURNED', 'DISPUTED'],
		};
		const newestFirst = q.tab === 'done';
		const rows = await this.prisma.order.findMany({
			where: {
				shopId: shop.id,
				status: { in: statuses[q.tab] },
				...(q.cursor ? { id: newestFirst ? { lt: q.cursor } : { gt: q.cursor } } : {}),
			},
			include: { items: true, events: { orderBy: { createdAt: 'asc' } }, shop: true, buyer: true },
			orderBy: { id: newestFirst ? 'desc' : 'asc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: await Promise.all(page.map((o) => this.shopView(o))),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async shopGet(user: AuthUser, orderId: string) {
		const { order } = await this.myShopOrder(user, orderId);
		return {
			...(await this.shopView(order)),
			chatUnread: await chatUnread(this.prisma, order.id, 'SHOP'),
		};
	}

	async shopAct(
		user: AuthUser,
		orderId: string,
		action: 'accept' | 'reject' | 'ready' | 'cancel' | 'self_deliver' | 'failed' | 'returned',
		body: { prepMinutes?: number; reasonCode?: string; note?: string } = {},
	): Promise<ShopOrderView> {
		const { shop, order } = await this.myShopOrder(user, orderId);
		// A shop paused by staff (D-113) takes no new orders but may still finish or refuse the ones
		// already running, so no buyer is left waiting.
		const mayFinish = shop.status === 'SUSPENDED' && action !== 'accept';
		if (shop.status !== 'ACTIVE' && !mayFinish)
			throw AppError.forbidden('SHOP_NOT_ACTIVE', 'Your shop is not active.');
		await this.prisma.$transaction(async (tx) => {
			switch (action) {
				case 'accept':
					return this.move(tx, order, 'CONFIRMED', 'SHOP', user.id, {
						data: { prepMinutes: body.prepMinutes },
						meta: { prepMinutes: body.prepMinutes },
					});
				case 'reject':
					return this.move(tx, order, 'REJECTED', 'SHOP', user.id, {
						reason: body.reasonCode,
						data: { cancelReasonCode: body.reasonCode },
					});
				case 'ready':
					return this.move(tx, order, 'READY_FOR_PICKUP', 'SHOP', user.id);
				case 'cancel':
					return this.move(tx, order, 'CANCELLED', 'SHOP', user.id, {
						reason: body.reasonCode,
						data: {
							cancelReasonCode: body.reasonCode,
							cancelledBy: 'SHOP',
							cancelNote: body.note ?? null,
						},
					});
				case 'self_deliver':
					// Owner decision Q-07: shops may deliver themselves — also after "no rider found".
					// Lock the order row first: a "request rider" tap at the same moment updates this row
					// and creates the delivery; without the lock we could check for a delivery before it
					// commits and end up both out with the shop and searching for a rider.
					await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
					await this.deliveryViews?.beforeSelfDelivery(tx, order.id);
					return this.move(tx, order, 'OUT_FOR_DELIVERY', 'SHOP', user.id, {
						data: { fulfilment: 'SHOP_DELIVERY' },
						meta: { selfDelivery: true },
					});
				case 'failed':
					if (order.fulfilment !== 'SHOP_DELIVERY')
						throw AppError.conflict('ORDER_NOT_ALLOWED', 'A rider handles this delivery.');
					return this.move(tx, order, 'DELIVERY_FAILED', 'SHOP', user.id, {
						reason: body.reasonCode,
					});
				case 'returned':
					if (order.fulfilment !== 'SHOP_DELIVERY')
						throw AppError.conflict('ORDER_NOT_ALLOWED', 'A rider handles this delivery.');
					return this.move(tx, order, 'RETURNED', 'SHOP', user.id);
			}
		});
		if (action === 'accept' || action === 'reject') {
			await this.timers.cancel('order.shop-reminder', order.id, 1);
			await this.timers.cancel('order.shop-timeout', order.id, 1);
		}
		return this.shopGet(user, orderId);
	}

	/** Shop delivered it itself: the buyer's 4-digit code proves the handover (08 §6). */
	async shopDelivered(user: AuthUser, orderId: string, code: string): Promise<ShopOrderView> {
		const { order } = await this.myShopOrder(user, orderId);
		if (order.status !== 'OUT_FOR_DELIVERY' || order.fulfilment !== 'SHOP_DELIVERY')
			throw AppError.conflict(
				'ORDER_NOT_ALLOWED',
				'This order is not out for delivery by your shop.',
			);
		await this.verifyDeliveryCode(order, code);
		await this.prisma.$transaction(async (tx) => {
			await this.move(tx, order, 'DELIVERED', 'SHOP', user.id, {
				data: { paymentStatus: 'COLLECTED' },
			});
			for (const item of order.items) {
				await tx.product.update({
					where: { id: item.productId },
					data: { soldCount: { increment: item.quantity } },
				});
			}
		});
		await this.timers.schedule(
			{ timer: 'order.complete', entityId: order.id, version: 1 },
			new Date(Date.now() + 24 * 3_600_000),
		);
		return this.shopGet(user, orderId);
	}

	// ───────────────────────────── helpers for other modules ─────────────────────────────

	/**
	 * The buyer's 4-digit code proves the handover — shop self-delivery and riders alike (D-057).
	 * Constant-time compare; 5 wrong codes lock it (support must help). Never logged.
	 */
	async verifyDeliveryCode(
		order: { id: string; deliveryCodeEnc: Uint8Array | null; deliveryCodeTries: number },
		code: string,
	): Promise<void> {
		// Reserve this try BEFORE comparing: one atomic UPDATE per guess, so parallel guesses can
		// never compare more than MAX_CODE_TRIES times (no brute force of the 4-digit code).
		const reserved = await this.prisma.order.updateMany({
			where: { id: order.id, deliveryCodeTries: { lt: MAX_CODE_TRIES } },
			data: { deliveryCodeTries: { increment: 1 } },
		});
		if (reserved.count !== 1)
			throw AppError.tooManyRequests(
				0,
				'CODE_LOCKED',
				'Too many wrong codes. Please contact QareebGo support.',
			);
		const expected = order.deliveryCodeEnc
			? decrypt(this.env.DATA_ENCRYPTION_KEY, order.deliveryCodeEnc)
			: '';
		const ok =
			expected.length === 4 &&
			safeEqual(Buffer.from(expected), Buffer.from(code.padEnd(4, ' ').slice(0, 4)));
		if (ok) return;
		const { deliveryCodeTries: used } = await this.prisma.order.findUniqueOrThrow({
			where: { id: order.id },
			select: { deliveryCodeTries: true },
		});
		throw AppError.unprocessable(
			'CODE_INVALID',
			'Wrong delivery code. Ask the buyer to check the app.',
			{ triesLeft: Math.max(0, MAX_CODE_TRIES - used) },
		);
	}

	/** Products sold counter after a delivery (inside the delivery transaction). */
	async countSold(tx: Db, orderId: string): Promise<void> {
		const items = await tx.orderItem.findMany({ where: { orderId } });
		for (const item of items)
			await tx.product.update({
				where: { id: item.productId },
				data: { soldCount: { increment: item.quantity } },
			});
	}

	/** Closes the dispute window 24 h after delivery. */
	scheduleCompletion(orderId: string) {
		return this.timers.schedule(
			{ timer: 'order.complete', entityId: orderId, version: 1 },
			new Date(Date.now() + 24 * 3_600_000),
		);
	}

	/** Decrypted delivery code for the buyer's push / inbox text (worker only). */
	async deliveryCodeFor(orderId: string): Promise<string | null> {
		const o = await this.prisma.order.findUnique({
			where: { id: orderId },
			select: { deliveryCodeEnc: true },
		});
		return o?.deliveryCodeEnc ? decrypt(this.env.DATA_ENCRYPTION_KEY, o.deliveryCodeEnc) : null;
	}

	/** Display helpers for notifications. */
	static money(paisa: number) {
		return formatPKR(paisa);
	}

	static maskedPhone(phone: string) {
		return maskPhone(phone);
	}

	loadAny(orderId: string) {
		return this.loadOrder({ id: orderId });
	}

	baseViewFor(o: OrderRow) {
		return this.baseView(o);
	}

	adminDeliveryFor(orderId: string) {
		return this.deliveryOf('forAdmin', orderId);
	}
}
