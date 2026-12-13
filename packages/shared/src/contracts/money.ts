/**
 * Money (M5) under the owner's model (D-067, D-074): buyers pay shops, shops pay riders in cash,
 * and each shop gets a WEEKLY BILL for QareebGo's commission + delivery cut, paid by
 * Easypaisa/JazzCash and confirmed by staff. Reviews and complaints (task 5.6) live here too.
 */
import { z } from 'zod';
import { LedgerTransactionKind, TicketCategory, TicketStatus } from '../enums';
import { paginatedSchema, paginationQuerySchema } from '../schemas/common';

const paisa = z.number().int();
const isoDate = z.iso.date();

export const SHOP_BILL_STATUSES = ['ISSUED', 'PAYMENT_SUBMITTED', 'PAID', 'WAIVED'] as const;
export const ShopBillStatus = z.enum(SHOP_BILL_STATUSES);
export const BILL_PAY_METHODS = ['EASYPAISA', 'JAZZCASH', 'BANK', 'OFFICE'] as const;

/** One line of a shop statement (a ledger entry of the shop's account). */
export const statementLine = z.object({
	at: z.iso.datetime(),
	kind: z.string(),
	orderNo: z.string().nullable(),
	memo: z.string().nullable(),
	/** + = the shop owes more (a charge), − = paid or credited. */
	amountPaisa: paisa,
	/** For an order line: the value of the goods sold (what the commission was taken on). */
	orderItemsPaisa: paisa.nullable().default(null),
});
export type StatementLine = z.infer<typeof statementLine>;

export const shopBillView = z.object({
	id: z.uuid(),
	periodStart: isoDate,
	periodEnd: isoDate,
	ordersCount: z.number().int(),
	commissionPaisa: paisa,
	deliveryCutPaisa: paisa,
	creditsPaisa: paisa,
	/** Older balance carried into this bill (unpaid rest of earlier bills; negative = overpaid). */
	carriedPaisa: paisa,
	amountPaisa: paisa,
	status: ShopBillStatus,
	dueDate: isoDate,
	overdue: z.boolean(),
	payment: z
		.object({
			method: z.enum(BILL_PAY_METHODS),
			referenceNo: z.string(),
			submittedAt: z.iso.datetime(),
			hasProof: z.boolean(),
		})
		.nullable(),
	paidAt: z.iso.datetime().nullable(),
});
export type ShopBillView = z.infer<typeof shopBillView>;

/** Where shops send the money (app_settings `finance.collection`, set by the owner). */
export const collectionAccountView = z.object({
	method: z.enum(BILL_PAY_METHODS),
	accountTitle: z.string(),
	accountNumber: z.string(),
	note: z.string().nullable(),
});

export const shopMoneyView = z.object({
	/** Debit-positive account balance in words: OWES / SETTLED / CREDIT. */
	balance: z.object({ state: z.enum(['OWES', 'SETTLED', 'CREDIT']), amountPaisa: paisa }),
	/** Charges since the last bill (shown as "this week so far"). */
	currentWeek: z.object({ ordersCount: z.number().int(), chargesPaisa: paisa }),
	bills: z.array(shopBillView),
	/** null until the owner sets QareebGo's payment account — the app then says "contact us". */
	payTo: collectionAccountView.nullable(),
	/** Riders who still have cash to return to this shop (cash jobs). */
	cashWithRiders: z.array(
		z.object({
			deliveryId: z.uuid(),
			orderId: z.uuid(),
			orderNo: z.string(),
			riderName: z.string(),
			amountPaisa: paisa,
		}),
	),
});
export type ShopMoneyView = z.infer<typeof shopMoneyView>;

export const billStatementView = z.object({ bill: shopBillView, lines: z.array(statementLine) });
export type BillStatementView = z.infer<typeof billStatementView>;

export const payBillBody = z
	.object({
		method: z.enum(BILL_PAY_METHODS),
		referenceNo: z.string().trim().min(3).max(60),
		proofFileId: z.uuid().optional(),
	})
	.strict();
export type PayBillBody = z.input<typeof payBillBody>;

// ───────────────────────────── staff ─────────────────────────────

export const adminBillQuery = paginationQuerySchema
	.extend({
		status: ShopBillStatus.optional(),
		overdue: z.enum(['true', 'false']).optional(),
		districtId: z.uuid().optional(),
	})
	.strict();
export const adminBillItem = shopBillView.extend({
	shopId: z.uuid(),
	shopName: z.string(),
	districtName: z.string(),
	/** The shop's whole outstanding balance now (may include newer charges). */
	shopBalancePaisa: paisa,
});
export const adminBillPage = paginatedSchema(adminBillItem);
export const confirmBillBody = z
	.object({
		/** What actually arrived (part payments are fine — the ledger keeps the rest owed). */
		amountPaisa: z.number().int().min(1).max(100_000_000),
		note: z.string().trim().max(300).optional(),
	})
	.strict();
export const rejectBillPaymentBody = z
	.object({ reason: z.string().trim().min(3).max(300) })
	.strict();
export const waiveBillBody = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

/** A credit (or extra charge) to one shop, with a reason — e.g. after a complaint. */
export const shopAdjustmentBody = z
	.object({
		direction: z.enum(['CREDIT', 'CHARGE']),
		amountPaisa: z.number().int().min(1).max(10_000_000),
		reason: z.string().trim().min(5).max(300),
		ticketId: z.uuid().optional(),
	})
	.strict();

export const financeReportQuery = z
	.object({ from: isoDate, to: isoDate, districtId: z.uuid().optional() })
	.strict();
export const financeReport = z.object({
	from: isoDate,
	to: isoDate,
	ordersDelivered: z.number().int(),
	itemsSalesPaisa: paisa,
	commissionPaisa: paisa,
	deliveryCutPaisa: paisa,
	creditsPaisa: paisa,
	collectedPaisa: paisa,
	/** Sum of all shops' unpaid balances now. */
	outstandingPaisa: paisa,
	byShop: z.array(
		z.object({
			shopId: z.uuid(),
			shopName: z.string(),
			orders: z.number().int(),
			commissionPaisa: paisa,
			deliveryCutPaisa: paisa,
			balancePaisa: paisa,
		}),
	),
	riderCash: z.array(
		z.object({
			riderId: z.uuid(),
			riderName: z.string().nullable(),
			cashInHandPaisa: paisa,
			oldestSince: z.iso.datetime().nullable(),
		}),
	),
});
export type FinanceReport = z.infer<typeof financeReport>;

export const reconciliationView = z.object({
	id: z.uuid(),
	ok: z.boolean(),
	startedAt: z.iso.datetime(),
	finishedAt: z.iso.datetime().nullable(),
	checks: z.array(
		z.object({
			name: z.string(),
			ok: z.boolean(),
			detail: z.string(),
			fixed: z.number().int().default(0),
		}),
	),
});
export type ReconciliationView = z.infer<typeof reconciliationView>;

// ───────────────────────────── reviews & complaints (5.6) ─────────────────────────────

export const REVIEW_TAGS_SHOP = [
	'FRESH',
	'GOOD_PRICE',
	'WELL_PACKED',
	'FAST',
	'MISSING_ITEMS',
	'POOR_QUALITY',
] as const;
export const REVIEW_TAGS_RIDER = ['POLITE', 'ON_TIME', 'CAREFUL', 'LATE', 'RUDE'] as const;

const stars = z.number().int().min(1).max(5);
export const reviewBody = z
	.object({
		shop: z
			.object({
				stars,
				tags: z.array(z.enum(REVIEW_TAGS_SHOP)).max(6).default([]),
				comment: z.string().trim().max(500).optional(),
			})
			.strict(),
		rider: z
			.object({ stars, tags: z.array(z.enum(REVIEW_TAGS_RIDER)).max(5).default([]) })
			.strict()
			.optional(),
	})
	.strict();
export type ReviewBody = z.input<typeof reviewBody>;

export const reviewView = z.object({
	id: z.uuid(),
	stars: z.number().int(),
	tags: z.array(z.string()),
	comment: z.string().nullable(),
	/** First name only. */
	author: z.string(),
	at: z.iso.datetime(),
});
export const shopReviewsPage = paginatedSchema(reviewView).extend({
	ratingAvg: z.number(),
	ratingCount: z.number().int(),
});
export const shopReviewsQuery = paginationQuerySchema.strict();

/** What the buyer may still do on a delivered order. */
export const orderAfterSalesView = z.object({
	canReview: z.boolean(),
	canRateRider: z.boolean(),
	myReview: z
		.object({ shopStars: z.number().int(), riderStars: z.number().int().nullable() })
		.nullable(),
	canComplain: z.boolean(),
	complaintUntil: z.iso.datetime().nullable(),
	ticketId: z.uuid().nullable(),
});
export type OrderAfterSalesView = z.infer<typeof orderAfterSalesView>;

export const openTicketBody = z
	.object({
		category: TicketCategory.schema,
		message: z.string().trim().min(5).max(1000),
		photoFileId: z.uuid().optional(),
	})
	.strict();
export type OpenTicketBody = z.input<typeof openTicketBody>;
export const ticketMessageBody = z
	.object({ message: z.string().trim().min(1).max(1000), photoFileId: z.uuid().optional() })
	.strict();

export const ticketView = z.object({
	id: z.uuid(),
	orderId: z.uuid().nullable(),
	orderNo: z.string().nullable(),
	shopName: z.string().nullable(),
	category: TicketCategory.schema,
	status: TicketStatus.schema,
	resolution: z.string().nullable(),
	createdAt: z.iso.datetime(),
	messages: z.array(
		z.object({
			id: z.uuid(),
			from: z.enum(['BUYER', 'SHOP', 'QAREEBGO']),
			body: z.string(),
			hasPhoto: z.boolean(),
			at: z.iso.datetime(),
		}),
	),
	/** May the viewer write a message now. */
	canReply: z.boolean(),
});
export type TicketView = z.infer<typeof ticketView>;
export const ticketListItem = ticketView.omit({ messages: true });
export const ticketPage = paginatedSchema(ticketListItem);
export const adminBillDetail = billStatementView.extend({
	shop: z.object({ id: z.uuid(), name: z.string() }),
	shopBalancePaisa: paisa,
	proofFileId: z.uuid().nullable(),
});

export const adminTicketQuery = paginationQuerySchema
	.extend({ status: TicketStatus.schema.optional() })
	.strict();
export const resolveTicketBody = z
	.object({
		outcome: z.enum(['RESOLVED', 'REJECTED']),
		resolution: z.string().trim().min(5).max(1000),
		/** Optional commission credit to the shop (owner: the shop refunds the buyer itself). */
		shopCreditPaisa: z.number().int().min(0).max(10_000_000).default(0),
		/** Optional strike for the rider of this order. */
		riderStrike: z.boolean().default(false),
	})
	.strict();

// ───────────────────────────── money trail (D-100) ─────────────────────────────

/** One line of a ledger transaction, with a plain-English account name. */
export const ledgerLineView = z.object({
	account: z.string(),
	/** "QareebGo commission", "QareebGo delivery share", "Shop: Al-Noor Store", … */
	label: z.string(),
	direction: z.enum(['DEBIT', 'CREDIT']),
	amountPaisa: paisa,
});

/** One ledger transaction as staff see it. Ledger rows are never changed (append-only). */
export const ledgerTransactionView = z.object({
	id: z.uuid(),
	kind: LedgerTransactionKind.schema,
	at: z.iso.datetime(),
	memo: z.string().nullable(),
	/** Size of the transaction (sum of its debits). */
	amountPaisa: paisa,
	/** What it did to QareebGo's commission earnings (negative = given back). */
	commissionPaisa: paisa,
	/** What it did to QareebGo's delivery-share earnings. */
	deliveryCutPaisa: paisa,
	shop: z.object({ id: z.uuid(), name: z.string() }).nullable(),
	order: z.object({ id: z.uuid(), orderNo: z.string() }).nullable(),
	/** Staff member who made it (payments confirmed, adjustments); null = the system. */
	byStaff: z.string().nullable(),
	lines: z.array(ledgerLineView),
});
export type LedgerTransactionView = z.infer<typeof ledgerTransactionView>;

export const adminTransactionsQuery = paginationQuerySchema
	.extend({
		from: isoDate.optional(),
		to: isoDate.optional(),
		kind: LedgerTransactionKind.schema.optional(),
		shopId: z.uuid().optional(),
	})
	.strict();
export type AdminTransactionsQuery = z.input<typeof adminTransactionsQuery>;

export const adminTransactionsPage = paginatedSchema(ledgerTransactionView).extend({
	/** Over every transaction that matches the filters, not just this page. */
	totals: z.object({
		count: z.number().int(),
		commissionPaisa: paisa,
		deliveryCutPaisa: paisa,
		/** Money shops paid QareebGo (confirmed bill payments). */
		shopPaymentsPaisa: paisa,
	}),
});
export type AdminTransactionsPage = z.infer<typeof adminTransactionsPage>;

/** Where an order's money stands, for the staff order page. */
export const orderMoneyTrail = z.object({
	/** NOT_YET = not delivered yet; CHARGED = on the shop's account; NONE = cancelled / nothing due. */
	state: z.enum(['NOT_YET', 'CHARGED', 'NONE']),
	items: z.array(
		z.object({
			productId: z.uuid(),
			name: z.string(),
			lineTotalPaisa: paisa,
			commissionBps: z.number().int(),
			commissionPaisa: paisa,
		}),
	),
	commissionPaisa: paisa,
	/** QareebGo's share of the delivery fee (rider jobs only). */
	deliveryCutPaisa: paisa,
	/** What the rider keeps (rider jobs only). */
	riderFeePaisa: paisa.nullable(),
	/** commission + delivery share. */
	qareebgoEarnsPaisa: paisa,
	postings: z.array(ledgerTransactionView),
	/** The weekly bill this order's charge is on, once bills were made for that week. */
	bill: z
		.object({
			id: z.uuid(),
			periodStart: isoDate,
			periodEnd: isoDate,
			status: ShopBillStatus,
			amountPaisa: paisa,
		})
		.nullable(),
});
export type OrderMoneyTrail = z.infer<typeof orderMoneyTrail>;
