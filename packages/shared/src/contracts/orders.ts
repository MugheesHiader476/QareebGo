/**
 * Checkout, orders and shop order handling (docs/plan/06 §2 Buyer orders / Shop, 08 §1, 09 §1).
 * Every amount is computed on the server; the app only sends what and how many.
 */
import { z } from 'zod';
import { OrderStatus, SizeClass, StaffAlertKind, VehicleClass } from '../enums';
import { paginatedSchema, paginationQuerySchema } from '../schemas/common';
import { orderMoneyTrail } from './money';
import { adminDeliveryView, buyerDeliveryView, shopDeliveryView } from './riders';
import { shopHolidayInput } from './shops';

export const MAX_ORDER_LINES = 50;
export const MAX_LINE_QUANTITY = 99;
export const PREP_MINUTES_CHOICES = [10, 15, 20, 30, 45, 60] as const;

export const quoteBody = z
	.object({
		shopId: z.uuid(),
		items: z
			.array(
				z
					.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY) })
					.strict(),
			)
			.min(1)
			.max(MAX_ORDER_LINES)
			.refine(
				(items) => new Set(items.map((i) => i.productId)).size === items.length,
				'Each product once',
			),
		addressId: z.uuid(),
	})
	.strict();
export type QuoteBody = z.input<typeof quoteBody>;

/** Why a quote cannot be ordered yet (the app shows a friendly message per code). */
export const QUOTE_PROBLEMS = [
	'SHOP_CLOSED',
	'SHOP_UNAVAILABLE',
	'OUT_OF_RANGE',
	'BELOW_MINIMUM',
	'ITEMS_UNAVAILABLE',
	'ORDER_TOO_LARGE',
	'NEW_BUYER_LIMIT',
	/** A shop owner cannot order from their own shop (fake volume, self-ratings — 13 §2). */
	'OWN_SHOP',
] as const;
export const QuoteProblem = z.enum(QUOTE_PROBLEMS);

export const quoteLine = z.object({
	productId: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	unitLabel: z.string().nullable(),
	thumbUrl: z.url().nullable(),
	unitPricePaisa: z.number().int(),
	quantity: z.number().int(),
	lineTotalPaisa: z.number().int(),
	available: z.boolean(),
	/** Tracked stock left, when lower than asked. */
	maxQuantity: z.number().int().nullable(),
});

export const quoteResponse = z.object({
	/** Valid for 10 minutes; send it to POST /orders. */
	quoteId: z.uuid(),
	expiresAt: z.iso.datetime(),
	shop: z.object({
		id: z.uuid(),
		name: z.string(),
		nameUr: z.string().nullable(),
		isOpenNow: z.boolean(),
	}),
	lines: z.array(quoteLine),
	itemsSubtotalPaisa: z.number().int(),
	deliveryFeePaisa: z.number().int(),
	serviceFeePaisa: z.number().int(),
	totalPaisa: z.number().int(),
	minOrderPaisa: z.number().int(),
	vehicleClass: VehicleClass.schema,
	distanceM: z.number().int(),
	etaMinutes: z.number().int(),
	canOrder: z.boolean(),
	problems: z.array(QuoteProblem),
});
export type QuoteResponse = z.infer<typeof quoteResponse>;

export const placeOrderBody = z
	.object({
		quoteId: z.uuid(),
		paymentMethod: z.literal('COD'),
		note: z.string().trim().max(300).optional(),
	})
	.strict();
export type PlaceOrderBody = z.input<typeof placeOrderBody>;

/** Header every place-order call must send; the same key always returns the same order. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const idempotencyKeySchema = z
	.string()
	.regex(/^[A-Za-z0-9_-]{16,80}$/, 'Idempotency-Key: 16–80 letters, digits, - or _');

export const orderItemView = z.object({
	productId: z.uuid(),
	name: z.string(),
	unitLabel: z.string().nullable(),
	imageUrl: z.url().nullable(),
	unitPricePaisa: z.number().int(),
	quantity: z.number().int(),
	lineTotalPaisa: z.number().int(),
});

export const orderEventView = z.object({
	toStatus: OrderStatus.schema,
	actorType: z.string(),
	reason: z.string().nullable(),
	at: z.iso.datetime(),
});

export const orderView = z.object({
	id: z.uuid(),
	orderNo: z.string(),
	/** Chat messages from the other side not read yet (order detail only — D-084). */
	chatUnread: z.number().int().optional(),
	status: OrderStatus.schema,
	fulfilment: z.enum(['PLATFORM_DELIVERY', 'SHOP_DELIVERY', 'PICKUP_BY_BUYER']),
	shop: z.object({
		id: z.uuid(),
		name: z.string(),
		nameUr: z.string().nullable(),
		phone: z.string().nullable(),
	}),
	items: z.array(orderItemView),
	itemsSubtotalPaisa: z.number().int(),
	deliveryFeePaisa: z.number().int(),
	serviceFeePaisa: z.number().int(),
	totalPaisa: z.number().int(),
	paymentMethod: z.literal('COD'),
	paymentStatus: z.string(),
	note: z.string().nullable(),
	addressText: z.string(),
	prepMinutes: z.number().int().nullable(),
	cancelReasonCode: z.string().nullable(),
	placedAt: z.iso.datetime(),
	/** Buyer only, once the parcel can be delivered: give it only on receiving the parcel. */
	deliveryCode: z.string().nullable(),
	/** What the buyer may do now. */
	canCancel: z.boolean(),
	timeline: z.array(orderEventView),
	/** Rider delivery: rider card once assigned, live position after pickup (null otherwise). */
	delivery: buyerDeliveryView.nullable(),
});
export type OrderView = z.infer<typeof orderView>;

export const orderListItem = z.object({
	id: z.uuid(),
	orderNo: z.string(),
	status: OrderStatus.schema,
	shopName: z.string(),
	itemsCount: z.number().int(),
	totalPaisa: z.number().int(),
	placedAt: z.iso.datetime(),
});
export const orderListPage = paginatedSchema(orderListItem);
export const orderListQuery = paginationQuerySchema.strict();

/** "Shop again" on Home (doc 18 §2.7): the last delivered basket at today's prices, only what can be bought now. */
export const shopAgainView = z.object({
	last: z
		.object({
			orderId: z.uuid(),
			orderNo: z.string(),
			deliveredAt: z.iso.datetime(),
			shop: z.object({ id: z.uuid(), name: z.string(), nameUr: z.string().nullable() }),
			items: z.array(
				z.object({
					productId: z.uuid(),
					name: z.string(),
					nameUr: z.string().nullable(),
					unitLabel: z.string().nullable(),
					pricePaisa: z.number().int(),
					thumbUrl: z.url().nullable(),
					quantity: z.number().int().positive(),
				}),
			),
			/** Items of that order that are gone or out of stock now. */
			missingCount: z.number().int(),
		})
		.nullable(),
});
export type ShopAgainView = z.infer<typeof shopAgainView>;

export const BUYER_CANCEL_REASONS = [
	'CHANGED_MIND',
	'ORDERED_BY_MISTAKE',
	'TOO_SLOW',
	'OTHER',
] as const;
export const buyerCancelBody = z.object({ reasonCode: z.enum(BUYER_CANCEL_REASONS) }).strict();

// ───────────────────────────── shop side ─────────────────────────────

export const SHOP_REJECT_REASONS = [
	'OUT_OF_STOCK',
	'SHOP_CLOSING',
	'TOO_FAR',
	'PRICE_CHANGED',
	'OTHER',
] as const;
export const SHOP_ORDER_TABS = ['new', 'preparing', 'ready', 'out', 'done'] as const;

export const shopOrderQuery = paginationQuerySchema
	.extend({ tab: z.enum(SHOP_ORDER_TABS).default('new') })
	.strict();

export const shopOrderView = orderView
	.omit({ deliveryCode: true, canCancel: true, shop: true, delivery: true })
	.extend({
		/** Phone only while the order is active (to call about delivery); hidden afterwards. */
		buyer: z.object({
			firstName: z.string(),
			phone: z.string().nullable(),
			areaName: z.string().nullable(),
		}),
		distanceM: z.number().int().nullable(),
		vehicleClass: VehicleClass.schema.nullable(),
		/** Seconds left to accept (PLACED only). */
		respondWithinSec: z.number().int().nullable(),
		/** The rider job, once the shop requested one. */
		delivery: shopDeliveryView.nullable(),
		/** Suggested parcel details for the "Request rider" sheet. */
		parcel: z.object({
			sizeClass: SizeClass.schema,
			estWeightKg: z.number().nullable(),
			itemsValuePaisa: z.number().int(),
		}),
		/** Buttons the shop may press now. */
		actions: z.array(
			z.enum([
				'accept',
				'reject',
				'ready',
				'cancel',
				'request_rider',
				'self_deliver',
				'delivered',
				'failed',
				'returned',
			]),
		),
	});
export type ShopOrderView = z.infer<typeof shopOrderView>;
export const shopOrderPage = paginatedSchema(shopOrderView);

export const acceptOrderBody = z.object({ prepMinutes: z.number().int().min(5).max(240) }).strict();
export const rejectOrderBody = z.object({ reasonCode: z.enum(SHOP_REJECT_REASONS) }).strict();
export const shopCancelBody = z
	.object({ reasonCode: z.enum(SHOP_REJECT_REASONS), note: z.string().trim().max(300).optional() })
	.strict();
export const deliveredBody = z
	.object({ code: z.string().regex(/^\d{4}$/, 'The code has 4 digits') })
	.strict();
export const failedBody = z
	.object({ reasonCode: z.enum(['BUYER_UNREACHABLE', 'BUYER_REFUSED', 'WRONG_ADDRESS', 'OTHER']) })
	.strict();

// ───────────────────────────── shop settings ─────────────────────────────

export const shopSettingsBody = z
	.object({
		/** false = pause orders now (even inside working hours). */
		isOpen: z.boolean().optional(),
		hours: z
			.array(
				z
					.object({
						weekday: z.number().int().min(0).max(6),
						opensAt: z
							.string()
							.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
							.nullable(),
						closesAt: z
							.string()
							.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
							.nullable(),
						closed: z.boolean().default(false),
					})
					.strict()
					.refine(
						(h) => h.closed || (h.opensAt !== null && h.closesAt !== null),
						'Give both times or mark closed',
					),
			)
			.max(7)
			.refine((d) => new Set(d.map((h) => h.weekday)).size === d.length, 'Each day once')
			.optional(),
		deliveryMode: z.enum(['PLATFORM', 'SELF', 'BOTH']).optional(),
		minOrderPaisa: z.number().int().min(0).max(10_000_000).optional(),
		maxDeliveryKm: z.number().int().min(1).max(50).optional(),
		/** Auto-accept (D-095): only shops that meet the rules may switch it on. */
		autoAccept: z.boolean().optional(),
		/** Holiday mode (D-098): set dates to close the shop on those days; null ends it. */
		holiday: shopHolidayInput.nullable().optional(),
	})
	.strict()
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type ShopSettingsBody = z.input<typeof shopSettingsBody>;

// ───────────────────────────── admin ─────────────────────────────

export const adminOrderQuery = paginationQuerySchema
	.extend({
		status: OrderStatus.schema.optional(),
		stuck: z.enum(['true', 'false']).optional(),
		districtId: z.uuid().optional(),
	})
	.strict();

export const adminOrderItem = orderListItem.extend({
	districtName: z.string(),
	fulfilment: z.string(),
	minutesInStatus: z.number().int(),
	stuck: z.boolean(),
	/** Open staff alerts on this order (D-113): staff must act, whatever the time in status. */
	needsAction: z.array(StaffAlertKind.schema),
});
export const adminOrderPage = paginatedSchema(adminOrderItem);
export const adminOrderCounts = z.record(z.string(), z.number().int());

export const adminOrderDetail = orderView
	.omit({ deliveryCode: true, canCancel: true, delivery: true })
	.extend({
		delivery: adminDeliveryView.nullable(),
		buyer: z.object({ id: z.uuid(), name: z.string().nullable(), phoneMasked: z.string() }),
		districtName: z.string(),
		commissionPaisa: z.number().int(),
		vehicleClass: VehicleClass.schema.nullable(),
		distanceM: z.number().int().nullable(),
		canCancel: z.boolean(),
		timeline: z.array(orderEventView.extend({ actorId: z.uuid().nullable() })),
		/** Commission per item, ledger postings and the weekly bill (D-100). */
		money: orderMoneyTrail,
		/** Open staff alerts (D-113). */
		alerts: z.array(z.object({ kind: StaffAlertKind.schema, at: z.iso.datetime() })),
	});
export type AdminOrderDetail = z.infer<typeof adminOrderDetail>;
export const adminCancelOrderBody = z
	.object({ reasonCode: z.string().trim().min(2).max(40), note: z.string().trim().min(3).max(500) })
	.strict();

// ───────────────────────────── notifications inbox ─────────────────────────────

export const notificationView = z.object({
	id: z.uuid(),
	type: z.string(),
	title: z.string(),
	body: z.string(),
	data: z.record(z.string(), z.unknown()).nullable(),
	readAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
});
export const notificationPage = paginatedSchema(notificationView).extend({
	unread: z.number().int(),
});
export const ackBody = z.object({ notificationId: z.uuid() }).strict();

/** Most test rings a person may send in the window (D-096). */
export const TEST_RING_LIMIT = { count: 3, windowSeconds: 600 } as const;

/** "Test ring" (battery-saver guide, D-096): pushed to the caller's own phones only. */
export const testRingResponse = z.object({
	/** Phones of this account that can receive pushes (0 = turn notifications on first). */
	devices: z.number().int(),
	/** The Android channel it rang on — the same one real orders / job offers use. */
	channel: z.enum(['orders', 'updates', 'jobs']),
});
export type TestRingResponse = z.infer<typeof testRingResponse>;
