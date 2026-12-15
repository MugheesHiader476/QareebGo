/**
 * Money (M5): ledger postings, weekly shop bills and payments, rider cash handover, finance
 * reports and reconciliation, ratings and complaints. Owner's model: D-067, D-074.
 */
import { AlertsModule } from '../alerts/alerts.module.js';
import { Controller, Get, Headers, HttpCode, Module, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminBillDetail,
	adminBillPage,
	adminBillQuery,
	adminTicketQuery,
	adminTransactionsPage,
	adminTransactionsQuery,
	billStatementView,
	confirmBillBody,
	idempotencyKeySchema,
	financeReport,
	financeReportQuery,
	openTicketBody,
	orderAfterSalesView,
	payBillBody,
	reconciliationView,
	rejectBillPaymentBody,
	resolveTicketBody,
	reviewBody,
	shopAdjustmentBody,
	shopBillView,
	shopMoneyView,
	shopReviewsPage,
	shopReviewsQuery,
	ticketMessageBody,
	ticketPage,
	ticketView,
	toCsv,
	waiveBillBody,
} from '@qareebgo/shared';

/** "2026-12-13 14:05" in Pakistan time, for CSV files. */
const pkDateTime = (iso: string) =>
	new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AdminModule } from '../admin/admin.module.js';
import { Audit } from '../admin/audit.interceptor.js';
import { AppError } from '../common/app-error.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, ClientIp, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { Public } from '../auth/public.decorator.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { DeliveryModule } from '../delivery/delivery.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { AdminMoneyService } from './admin-money.service.js';
import { LedgerService } from './ledger.service.js';
import { MoneyEventsHandler } from './money-events.handler.js';
import { MoneyTrailService } from './money-trail.service.js';
import { MoneyService } from './money.service.js';
import { PrivateImagesService } from './private-images.service.js';
import { ReconciliationService } from './reconciliation.service.js';
import { ReviewsTicketsService } from './reviews-tickets.service.js';

const id = () => ZParam('id', z.uuid());
const page = paginationQuery();
function paginationQuery() {
	return z
		.object({
			limit: z.coerce.number().int().min(1).max(50).default(20),
			cursor: z.string().max(64).optional(),
		})
		.strict();
}

@ApiTags('shop-money')
@ApiBearerAuth()
@Controller('shop')
export class ShopMoneyController {
	constructor(
		private readonly money: MoneyService,
		private readonly tickets: ReviewsTicketsService,
	) {}

	@Get('money')
	@ApiContract({
		summary: 'What the shop owes QareebGo, bills, where to pay, cash still with riders',
		response: shopMoneyView,
	})
	overview(@CurrentUser() user: AuthUser) {
		return this.money.shopMoney(user);
	}

	@Get('bills/:id')
	@ApiContract({
		summary: 'One weekly bill with its order lines',
		params: { id: 'Bill id' },
		response: billStatementView,
	})
	bill(@CurrentUser() user: AuthUser, @id() billId: string) {
		return this.money.billStatement(user, billId);
	}

	@Post('bills/:id/pay')
	@HttpCode(200)
	@ApiContract({
		summary: 'I paid: method + reference (+ screenshot) for QareebGo to confirm',
		params: { id: 'Bill id' },
		body: payBillBody,
		response: shopBillView,
	})
	pay(
		@CurrentUser() user: AuthUser,
		@id() billId: string,
		@ZBody(payBillBody) body: z.output<typeof payBillBody>,
	) {
		return this.money.payBill(user, billId, body);
	}

	@Post('orders/:id/rider-cash')
	@HttpCode(204)
	@ApiContract({
		summary: 'The rider brought back the cash collected from the buyer',
		params: { id: 'Order id' },
	})
	async riderCash(@CurrentUser() user: AuthUser, @id() orderId: string) {
		await this.money.shopConfirmCash(user, orderId);
	}

	@Get('tickets')
	@ApiContract({ summary: 'Complaints about my orders', query: page, response: ticketPage })
	list(@CurrentUser() user: AuthUser, @ZQuery(page) q: z.output<typeof page>) {
		return this.tickets.shopTickets(user, q);
	}

	@Get('tickets/:id')
	@ApiContract({ summary: 'One complaint', params: { id: 'Ticket id' }, response: ticketView })
	ticket(@CurrentUser() user: AuthUser, @id() ticketId: string) {
		return this.tickets.shopTicket(user, ticketId);
	}

	@Post('tickets/:id/messages')
	@HttpCode(200)
	@ApiContract({
		summary: 'Answer a complaint',
		params: { id: 'Ticket id' },
		body: ticketMessageBody,
		response: ticketView,
	})
	reply(
		@CurrentUser() user: AuthUser,
		@id() ticketId: string,
		@ZBody(ticketMessageBody) body: z.output<typeof ticketMessageBody>,
	) {
		return this.tickets.reply(user, ticketId, 'SHOP', body);
	}
}

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class BuyerAfterSalesController {
	constructor(private readonly tickets: ReviewsTicketsService) {}

	@Get('orders/:id/after-sales')
	@ApiContract({
		summary: 'Can I rate / complain about this order',
		params: { id: 'Order id' },
		response: orderAfterSalesView,
	})
	afterSales(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.tickets.afterSales(user, orderId);
	}

	@Post('orders/:id/reviews')
	@HttpCode(200)
	@ApiContract({
		summary: 'Rate the shop (and the rider) after delivery — once',
		params: { id: 'Order id' },
		body: reviewBody,
		response: orderAfterSalesView,
		errors: { 409: 'REVIEW_NOT_ALLOWED' },
	})
	review(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(reviewBody) body: z.output<typeof reviewBody>,
	) {
		return this.tickets.review(user, orderId, body);
	}

	@Post('orders/:id/tickets')
	@ApiContract({
		summary: 'Complain within 24 h of delivery (order becomes DISPUTED)',
		params: { id: 'Order id' },
		body: openTicketBody,
		response: ticketView,
		status: 201,
		errors: { 409: 'COMPLAINT_NOT_ALLOWED' },
	})
	open(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(openTicketBody) body: z.output<typeof openTicketBody>,
	) {
		return this.tickets.openTicket(user, orderId, body);
	}

	@Get('tickets/:id')
	@ApiContract({ summary: 'My complaint', params: { id: 'Ticket id' }, response: ticketView })
	ticket(@CurrentUser() user: AuthUser, @id() ticketId: string) {
		return this.tickets.buyerTicket(user, ticketId);
	}

	@Post('tickets/:id/messages')
	@HttpCode(200)
	@ApiContract({
		summary: 'Write in my complaint',
		params: { id: 'Ticket id' },
		body: ticketMessageBody,
		response: ticketView,
	})
	reply(
		@CurrentUser() user: AuthUser,
		@id() ticketId: string,
		@ZBody(ticketMessageBody) body: z.output<typeof ticketMessageBody>,
	) {
		return this.tickets.reply(user, ticketId, 'BUYER', body);
	}

	@Public()
	@Get('shops/:id/reviews')
	@ApiContract({
		summary: 'A shop’s reviews (first names only)',
		params: { id: 'Shop id' },
		query: shopReviewsQuery,
		response: shopReviewsPage,
	})
	shopReviews(
		@id() shopId: string,
		@ZQuery(shopReviewsQuery) q: z.output<typeof shopReviewsQuery>,
	) {
		return this.tickets.shopReviews(shopId, q);
	}
}

@ApiTags('admin-finance')
@ApiBearerAuth()
@Controller('admin')
export class AdminMoneyController {
	constructor(
		private readonly admin: AdminMoneyService,
		private readonly money: MoneyService,
		private readonly reconciliation: ReconciliationService,
		private readonly tickets: ReviewsTicketsService,
		private readonly images: PrivateImagesService,
		private readonly trail: MoneyTrailService,
	) {}

	@AdminOnly('finance.deposits')
	@Get('finance/transactions')
	@ApiContract({
		summary: 'Every ledger transaction, newest first, with totals for the filters (D-100)',
		query: adminTransactionsQuery,
		response: adminTransactionsPage,
	})
	transactions(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminTransactionsQuery) q: z.output<typeof adminTransactionsQuery>,
	) {
		return this.trail.list(admin, q);
	}

	@AdminOnly('finance.deposits')
	@Get('finance/transactions.csv')
	@ApiContract({
		summary: 'The same transactions as CSV (one row per ledger line)',
		query: adminTransactionsQuery,
	})
	async transactionsCsv(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminTransactionsQuery) q: z.output<typeof adminTransactionsQuery>,
		@Res() res: Response,
	) {
		const rs = (p: number) => (p / 100).toFixed(2);
		const rows = await this.trail.all(admin, q);
		const csv = toCsv([
			[
				'Time (Pakistan)',
				'Type',
				'Order',
				'Shop',
				'Account',
				'Debit (Rs)',
				'Credit (Rs)',
				'Memo',
				'By',
			],
			...rows.flatMap((t) =>
				t.lines.map((l) => [
					pkDateTime(t.at),
					t.kind,
					t.order?.orderNo ?? '',
					t.shop?.name ?? '',
					l.label,
					l.direction === 'DEBIT' ? rs(l.amountPaisa) : '',
					l.direction === 'CREDIT' ? rs(l.amountPaisa) : '',
					t.memo ?? '',
					t.byStaff ?? 'System',
				]),
			),
		]);
		res.setHeader('Content-Type', 'text/csv; charset=utf-8');
		res.setHeader(
			'Content-Disposition',
			`attachment; filename="qareebgo-transactions-${q.from ?? 'start'}-to-${q.to ?? 'now'}.csv"`,
		);
		res.setHeader('Cache-Control', 'no-store');
		res.send(String.fromCharCode(0xfeff) + csv);
	}

	@AdminOnly('finance.deposits')
	@Get('bills/:id/proof')
	@ApiContract({
		summary: 'Watermarked payment screenshot (JPEG); every view is audited',
		params: { id: 'Bill id' },
	})
	async proof(
		@CurrentAdmin() admin: AuthAdmin,
		@id() billId: string,
		@ClientIp() ip: string,
		@Req() req: { id?: string },
		@Res() res: Response,
	) {
		const image = await this.images.billProof(admin, billId, { ip, requestId: req.id });
		res.setHeader('Content-Type', 'image/jpeg');
		res.setHeader('Cache-Control', 'no-store');
		res.send(image);
	}

	@AdminOnly('tickets.manage')
	@Get('tickets/:id/messages/:messageId/photo')
	@ApiContract({
		summary: 'Watermarked complaint photo (JPEG); every view is audited',
		params: { id: 'Ticket id', messageId: 'Message id' },
	})
	async ticketPhoto(
		@CurrentAdmin() admin: AuthAdmin,
		@id() ticketId: string,
		@ZParam('messageId', z.uuid()) messageId: string,
		@ClientIp() ip: string,
		@Req() req: { id?: string },
		@Res() res: Response,
	) {
		const image = await this.images.ticketPhoto(admin, ticketId, messageId, {
			ip,
			requestId: req.id,
		});
		res.setHeader('Content-Type', 'image/jpeg');
		res.setHeader('Cache-Control', 'no-store');
		res.send(image);
	}

	@AdminOnly('finance.deposits')
	@Get('bills')
	@ApiContract({
		summary: 'Shop bills (filter by status / overdue)',
		query: adminBillQuery,
		response: adminBillPage,
	})
	bills(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminBillQuery) q: z.output<typeof adminBillQuery>,
	) {
		return this.admin.bills(admin, q);
	}

	@AdminOnly('finance.deposits')
	@Get('bills/:id')
	@ApiContract({
		summary: 'Bill with its lines and the shop’s balance',
		params: { id: 'Bill id' },
		response: adminBillDetail,
	})
	bill(@CurrentAdmin() admin: AuthAdmin, @id() billId: string) {
		return this.admin.billDetail(admin, billId);
	}

	@AdminOnly('finance.deposits')
	@Post('bills/:id/confirm')
	@HttpCode(200)
	@Audit('bill.confirm', 'shop_bill')
	@ApiContract({
		summary: 'Money arrived — confirm the amount',
		params: { id: 'Bill id' },
		body: confirmBillBody,
		response: adminBillDetail,
	})
	confirm(
		@CurrentAdmin() admin: AuthAdmin,
		@id() billId: string,
		@ZBody(confirmBillBody) body: z.output<typeof confirmBillBody>,
	) {
		return this.admin.confirm(admin, billId, body);
	}

	@AdminOnly('finance.deposits')
	@Post('bills/:id/reject-payment')
	@HttpCode(200)
	@Audit('bill.reject_payment', 'shop_bill')
	@ApiContract({
		summary: 'The reference did not match a payment',
		params: { id: 'Bill id' },
		body: rejectBillPaymentBody,
		response: adminBillDetail,
	})
	reject(
		@CurrentAdmin() admin: AuthAdmin,
		@id() billId: string,
		@ZBody(rejectBillPaymentBody) body: z.output<typeof rejectBillPaymentBody>,
	) {
		return this.admin.rejectPayment(admin, billId, body.reason);
	}

	@AdminOnly('finance.refunds')
	@Post('bills/:id/waive')
	@HttpCode(200)
	@Audit('bill.waive', 'shop_bill')
	@ApiContract({
		summary: 'Forgive a bill (credit, never an edit)',
		params: { id: 'Bill id' },
		body: waiveBillBody,
		response: adminBillDetail,
	})
	waive(
		@CurrentAdmin() admin: AuthAdmin,
		@id() billId: string,
		@ZBody(waiveBillBody) body: z.output<typeof waiveBillBody>,
	) {
		return this.admin.waive(admin, billId, body.reason);
	}

	@AdminOnly('finance.refunds')
	@Post('shops/:id/adjustments')
	@HttpCode(200)
	@Audit('shop.adjustment', 'shop')
	@ApiContract({
		summary: 'Credit or charge a shop with a reason',
		params: { id: 'Shop id' },
		body: shopAdjustmentBody,
	})
	adjust(
		@CurrentAdmin() admin: AuthAdmin,
		@id() shopId: string,
		@ZBody(shopAdjustmentBody) body: z.output<typeof shopAdjustmentBody>,
		@Headers('idempotency-key') key: string | undefined,
	) {
		// A retried request (double click, lost response) must not credit or charge the shop twice:
		// the same Idempotency-Key from the same staff member posts once. Without a key, each request posts.
		const parsed = key === undefined ? undefined : idempotencyKeySchema.safeParse(key);
		if (parsed && !parsed.success)
			throw AppError.badRequest(
				'IDEMPOTENCY_KEY_INVALID',
				'Idempotency-Key: 16–80 letters, digits, - or _.',
			);
		const ledgerKey = parsed?.success
			? `adjust:${admin.id}:${parsed.data}`
			: `adjust:${randomUUID()}`;
		return this.admin.adjust(admin, shopId, body, ledgerKey);
	}

	@AdminOnly('settings.manage')
	@Post('finance/bills/generate')
	@HttpCode(200)
	@Audit('bills.generate', 'shop_bill')
	@ApiContract({ summary: 'Make last week’s bills now (normally automatic on Monday)' })
	async generate() {
		return { created: await this.money.generateBills(new Date()) };
	}

	@AdminOnly('finance.deposits')
	@Get('finance/report')
	@ApiContract({
		summary: 'Commission, delivery cut, collected, outstanding, rider cash',
		query: financeReportQuery,
		response: financeReport,
	})
	report(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(financeReportQuery) q: z.output<typeof financeReportQuery>,
	) {
		return this.admin.report(admin, q);
	}

	@AdminOnly('finance.deposits')
	@Get('finance/report.csv')
	@ApiContract({ summary: 'Same report as CSV', query: financeReportQuery })
	async reportCsv(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(financeReportQuery) q: z.output<typeof financeReportQuery>,
		@Res() res: Response,
	) {
		const csv = this.admin.reportCsv(await this.admin.report(admin, q));
		res.setHeader('Content-Type', 'text/csv; charset=utf-8');
		res.setHeader(
			'Content-Disposition',
			`attachment; filename="qareebgo-finance-${q.from}-to-${q.to}.csv"`,
		);
		res.setHeader('Cache-Control', 'no-store');
		// Byte-order mark so Excel opens Urdu shop names correctly.
		res.send(String.fromCharCode(0xfeff) + csv);
	}

	@AdminOnly('finance.deposits')
	@Get('finance/reconciliation')
	@ApiContract({ summary: 'Latest money check', response: reconciliationView.nullable() })
	latest() {
		return this.reconciliation.latest();
	}

	@AdminOnly('finance.deposits')
	@Post('finance/reconciliation')
	@HttpCode(200)
	@Audit('reconciliation.run', 'reconciliation_run')
	@ApiContract({ summary: 'Run the money check now', response: reconciliationView })
	run() {
		return this.reconciliation.run();
	}

	@AdminOnly('orders.manage')
	@Post('deliveries/:id/cash-handover')
	@HttpCode(204)
	@Audit('delivery.cash_handover', 'delivery')
	@ApiContract({
		summary: 'Confirm a rider gave the collected cash to the shop (dispute help)',
		params: { id: 'Delivery id' },
	})
	async cashHandover(@CurrentAdmin() admin: AuthAdmin, @id() deliveryId: string) {
		await this.money.confirmCashHandover(deliveryId, admin.id, undefined, admin.districtIds);
	}

	@AdminOnly('tickets.manage')
	@Get('tickets')
	@ApiContract({ summary: 'Complaints', query: adminTicketQuery, response: ticketPage })
	tickets_(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminTicketQuery) q: z.output<typeof adminTicketQuery>,
	) {
		return this.tickets.adminList(admin, q);
	}

	@AdminOnly('tickets.manage')
	@Get('tickets/:id')
	@ApiContract({ summary: 'One complaint', params: { id: 'Ticket id' }, response: ticketView })
	ticket(@CurrentAdmin() admin: AuthAdmin, @id() ticketId: string) {
		return this.tickets.adminTicket(admin, ticketId);
	}

	@AdminOnly('tickets.manage')
	@Post('tickets/:id/messages')
	@HttpCode(200)
	@Audit('ticket.message', 'ticket')
	@ApiContract({
		summary: 'Write to the buyer',
		params: { id: 'Ticket id' },
		body: ticketMessageBody,
		response: ticketView,
	})
	adminReply(
		@CurrentAdmin() admin: AuthAdmin,
		@id() ticketId: string,
		@ZBody(ticketMessageBody) body: z.output<typeof ticketMessageBody>,
	) {
		return this.tickets.adminReply(admin, ticketId, body.message);
	}

	@AdminOnly('tickets.manage')
	@Post('tickets/:id/resolve')
	@HttpCode(200)
	@Audit('ticket.resolve', 'ticket')
	@ApiContract({
		summary: 'Close a complaint (optional shop credit / rider strike)',
		params: { id: 'Ticket id' },
		body: resolveTicketBody,
		response: ticketView,
	})
	resolve(
		@CurrentAdmin() admin: AuthAdmin,
		@id() ticketId: string,
		@ZBody(resolveTicketBody) body: z.output<typeof resolveTicketBody>,
	) {
		return this.tickets.resolve(admin, ticketId, body);
	}

	@AdminOnly('tickets.manage')
	@Post('reviews/:id/hide')
	@HttpCode(200)
	@Audit('review.hide', 'review')
	@ApiContract({
		summary: 'Hide (or show again) a review',
		params: { id: 'Review id' },
		body: z.object({ hidden: z.boolean() }).strict(),
	})
	hide(
		@CurrentAdmin() admin: AuthAdmin,
		@id() reviewId: string,
		@ZBody(z.object({ hidden: z.boolean() }).strict()) body: { hidden: boolean },
	) {
		return this.tickets.hideReview(admin, reviewId, body.hidden);
	}
}

@Module({
	imports: [OrdersModule, DeliveryModule, NotificationsModule, AdminModule, AlertsModule],
	controllers: [ShopMoneyController, BuyerAfterSalesController, AdminMoneyController],
	providers: [
		LedgerService,
		MoneyService,
		AdminMoneyService,
		ReconciliationService,
		ReviewsTicketsService,
		MoneyEventsHandler,
		PrivateImagesService,
	],
})
export class MoneyModule {}
