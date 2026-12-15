/**
 * Money for shops and riders under the owner's model (tasks 5.2–5.4; D-067, D-074):
 *
 *  - Order delivered → the shop owes QareebGo its commission (+ the delivery cut on rider jobs).
 *    Posted from the `order.delivered` event (worker) with key `delivered:{orderId}`; the nightly
 *    reconciliation posts any that are missing (e.g. orders delivered before M5).
 *  - Monday 00:05 PKT → one BILL per shop for last Monday–Sunday; the shop pays by
 *    Easypaisa/JazzCash, sends the reference, staff confirm → SHOP_PAYMENT posting.
 *    The account balance stays the truth (part payments and older debts carry over).
 *  - Rider cash: QareebGo is not a party. The rider brings collected cash back to the shop and the
 *    shop confirms it here → the rider's cash in hand goes down (no ledger entry).
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	type BillStatementView,
	deliveredOrderLines,
	LEDGER_ACCOUNTS,
	lastBillWeek,
	nextBillRun,
	type payBillBody,
	shopBalanceView,
	type ShopBillView,
	type ShopMoneyView,
	type StatementLine,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { EventBus } from '../events/event-bus.js';
import { OutboxService } from '../events/outbox.service.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { findMyShop } from '../shops/shop-access.js';
import { LedgerService } from './ledger.service.js';

const BILL_TIMER = 'money.weekly-bills';
const DAY_MS = 86_400_000;
const pkToday = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

type BillRow = Awaited<ReturnType<PrismaService['shopBill']['findFirstOrThrow']>>;

@Injectable()
export class MoneyService implements OnModuleInit {
	private readonly logger = new Logger('Money');

	constructor(
		private readonly prisma: PrismaService,
		private readonly ledger: LedgerService,
		private readonly bus: EventBus,
		private readonly outbox: OutboxService,
		private readonly timers: TimersService,
		private readonly settings: SettingsService,
		private readonly rateLimit: RateLimitService,
	) {}

	onModuleInit(): void {
		this.bus.on('order.delivered', (e) =>
			this.postDelivered(String(e.payload.orderId)).then(() => undefined),
		);
		this.timers.handle(BILL_TIMER, (job) => this.onBillTimer(job));
		// On worker start (and every 5 min): make any bills a missed Monday did not (idempotent),
		// then make sure next Monday's run is scheduled.
		this.timers.registerReconciler('money', async () => {
			await this.generateBills(new Date());
			return this.scheduleNextBillRun();
		});
	}

	// ───────────────────────────── postings ─────────────────────────────

	/** Charges of one delivered order (idempotent). Returns false when there is nothing to post. */
	async postDelivered(orderId: string, db?: Db): Promise<boolean> {
		const o = await (db ?? this.prisma).order.findUnique({
			where: { id: orderId },
			select: {
				id: true,
				orderNo: true,
				shopId: true,
				status: true,
				fulfilment: true,
				commissionPaisa: true,
				delivery: { select: { status: true, platformDeliveryCutPaisa: true } },
			},
		});
		if (!o || !['DELIVERED', 'COMPLETED', 'DISPUTED'].includes(o.status)) return false;
		const riderJob = o.fulfilment === 'PLATFORM_DELIVERY' && o.delivery?.status === 'DELIVERED';
		const lines = deliveredOrderLines({
			shopId: o.shopId,
			commissionPaisa: Number(o.commissionPaisa),
			platformDeliveryCutPaisa: riderJob ? Number(o.delivery?.platformDeliveryCutPaisa ?? 0n) : 0,
		});
		if (!lines.length) return false;
		await this.ledger.post(
			{
				kind: riderJob ? 'ORDER_DELIVERED' : 'SHOP_DELIVERY_COMMISSION',
				idempotencyKey: `delivered:${o.id}`,
				referenceType: 'order',
				referenceId: o.id,
				memo: o.orderNo,
				lines,
			},
			db,
		);
		return true;
	}

	// ───────────────────────────── weekly bills ─────────────────────────────

	async scheduleNextBillRun(): Promise<number> {
		const at = nextBillRun(new Date());
		await this.timers.schedule(
			{ timer: BILL_TIMER, entityId: 'all', version: Math.floor(at.getTime() / 1000) },
			at,
		);
		return 1;
	}

	private async onBillTimer(_job: TimerJob) {
		await this.generateBills(new Date());
		await this.scheduleNextBillRun();
	}

	/** Shop account entries in [start, end) with what they were for. */
	private async shopEntries(shopId: string, from?: Date, to?: Date) {
		const account = await this.prisma.ledgerAccount.findUnique({
			where: { code: LEDGER_ACCOUNTS.shopPayable(shopId) },
			select: { id: true },
		});
		if (!account) return [];
		return this.prisma.ledgerEntry.findMany({
			where: {
				accountId: account.id,
				...(from || to
					? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
					: {}),
			},
			include: {
				transaction: {
					select: {
						kind: true,
						memo: true,
						referenceType: true,
						referenceId: true,
						entries: {
							select: { direction: true, amountPaisa: true, account: { select: { code: true } } },
						},
					},
				},
			},
			orderBy: { createdAt: 'asc' },
		});
	}

	/** Totals of a period from the shop's ledger entries (payments are not part of a bill). */
	private summarise(entries: Awaited<ReturnType<MoneyService['shopEntries']>>) {
		let orders = 0;
		let commission = 0;
		let delivery = 0;
		let credits = 0;
		for (const e of entries) {
			if (e.transaction.kind === 'SHOP_PAYMENT') continue;
			const amount = Number(e.amountPaisa);
			if (e.direction === 'CREDIT') {
				// A waived bill's credit only cancels that bill — it is not a credit of this week.
				if (e.transaction.referenceType !== 'shop_bill') credits += amount;
				continue;
			}
			if (
				e.transaction.kind === 'ORDER_DELIVERED' ||
				e.transaction.kind === 'SHOP_DELIVERY_COMMISSION'
			)
				orders += 1;
			for (const other of e.transaction.entries) {
				if (other.direction !== 'CREDIT') continue;
				if (other.account.code === LEDGER_ACCOUNTS.delivery) delivery += Number(other.amountPaisa);
				else if (other.account.code === LEDGER_ACCOUNTS.commission)
					commission += Number(other.amountPaisa);
			}
		}
		return {
			orders,
			commission,
			delivery,
			credits,
			net: Math.max(0, commission + delivery - credits),
		};
	}

	/** Debit-positive shop balance: entries before `end`, minus payments and credits made after it. */
	private async billableBalance(shopId: string, end: Date): Promise<number> {
		const [row] = await this.prisma.$queryRaw<
			{ before: bigint | null; later_credits: bigint | null }[]
		>`
			SELECT
				sum(CASE WHEN e.created_at < ${end} THEN (CASE WHEN e.direction = 'DEBIT' THEN e.amount_paisa ELSE -e.amount_paisa END) ELSE 0 END)::bigint AS before,
				sum(CASE WHEN e.created_at >= ${end} AND e.direction = 'CREDIT' THEN e.amount_paisa ELSE 0 END)::bigint AS later_credits
			FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
			WHERE a.code = ${LEDGER_ACCOUNTS.shopPayable(shopId)}`;
		return Number(row?.before ?? 0n) - Number(row?.later_credits ?? 0n);
	}

	/**
	 * One bill per shop for the week that ended before `at` (safe to run again, and catches up
	 * after a missed Monday). The bill follows the ACCOUNT BALANCE, so leftovers of part payments,
	 * overpayments and waivers carry over correctly:
	 *   amount = balance at the week end − later payments/credits − other bills still open (≥ 0).
	 * The week's charges (commission, delivery share, credits) are shown as the breakdown.
	 */
	async generateBills(at: Date): Promise<number> {
		const week = lastBillWeek(at);
		const cfg = await this.settings.get('finance.bills');
		const shops = await this.prisma.$queryRaw<{ shop_id: string }[]>`
			SELECT DISTINCT a.owner_id AS shop_id
			FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
			WHERE a.owner_type = 'SHOP' AND e.created_at < ${week.end}`;
		let created = 0;
		for (const { shop_id: shopId } of shops) {
			const exists = await this.prisma.shopBill.findUnique({
				where: { shopId_periodStart: { shopId, periodStart: asDate(week.startDate) } },
				select: { id: true },
			});
			if (exists) continue;
			const sum = this.summarise(await this.shopEntries(shopId, week.start, week.end));
			const open = await this.prisma.shopBill.aggregate({
				where: { shopId, status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] } },
				_sum: { amountPaisa: true },
			});
			const amount = Math.max(
				0,
				(await this.billableBalance(shopId, week.end)) - Number(open._sum.amountPaisa ?? 0n),
			);
			if (amount === 0) continue;
			const due = new Date(asDate(dateOnly(week.end)).getTime() + cfg.dueDays * DAY_MS);
			try {
				await this.prisma.$transaction(async (tx) => {
					const bill = await tx.shopBill.create({
						data: {
							shopId,
							periodStart: asDate(week.startDate),
							periodEnd: asDate(week.endDate),
							ordersCount: sum.orders,
							commissionPaisa: BigInt(sum.commission),
							deliveryCutPaisa: BigInt(sum.delivery),
							creditsPaisa: BigInt(sum.credits),
							amountPaisa: BigInt(amount),
							dueDate: due,
						},
					});
					await this.outbox.add(tx, {
						aggregateType: 'shop_bill',
						aggregateId: bill.id,
						eventType: 'bill.issued',
						payload: { billId: bill.id, shopId, amountPaisa: amount, dueDate: dateOnly(due) },
					});
				});
				created += 1;
			} catch {
				// Another worker made it at the same moment (unique shop + week): fine.
			}
		}
		this.logger.log({ week: week.startDate, created }, 'Weekly bills');
		return created;
	}

	// ───────────────────────────── shop views ─────────────────────────────

	private async myShop(user: AuthUser) {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		return shop;
	}

	billView(b: BillRow): ShopBillView {
		const open = b.status === 'ISSUED' || b.status === 'PAYMENT_SUBMITTED';
		return {
			id: b.id,
			periodStart: dateOnly(b.periodStart),
			periodEnd: dateOnly(b.periodEnd),
			ordersCount: b.ordersCount,
			commissionPaisa: Number(b.commissionPaisa),
			deliveryCutPaisa: Number(b.deliveryCutPaisa),
			creditsPaisa: Number(b.creditsPaisa),
			// Older balance carried into this bill (unpaid rest, or − an overpayment).
			carriedPaisa:
				Number(b.amountPaisa) -
				(Number(b.commissionPaisa) + Number(b.deliveryCutPaisa) - Number(b.creditsPaisa)),
			amountPaisa: Number(b.amountPaisa),
			status: b.status,
			dueDate: dateOnly(b.dueDate),
			overdue: open && dateOnly(b.dueDate) < pkToday(),
			payment:
				b.payMethod && b.payReference && b.paySubmittedAt
					? {
							method: b.payMethod as 'EASYPAISA',
							referenceNo: b.payReference,
							submittedAt: b.paySubmittedAt.toISOString(),
							hasProof: Boolean(b.payProofFileId),
						}
					: null,
			paidAt: b.paidAt?.toISOString() ?? null,
		};
	}

	async payTo() {
		const c = await this.settings.get('finance.collection');
		return c.method && c.accountNumber
			? {
					method: c.method,
					accountTitle: c.accountTitle,
					accountNumber: c.accountNumber,
					note: c.note || null,
				}
			: null;
	}

	async shopMoney(user: AuthUser): Promise<ShopMoneyView> {
		const shop = await this.myShop(user);
		const [balance, bills, last, cash] = await Promise.all([
			this.ledger.balance(LEDGER_ACCOUNTS.shopPayable(shop.id)),
			this.prisma.shopBill.findMany({
				where: { shopId: shop.id },
				orderBy: { periodStart: 'desc' },
				take: 12,
			}),
			Promise.resolve(lastBillWeek(new Date())),
			this.prisma.delivery.findMany({
				where: {
					order: { shopId: shop.id },
					status: 'DELIVERED',
					cashCollectedPaisa: { gt: 0n },
					cashHandedOverAt: null,
				},
				include: {
					order: { select: { orderNo: true } },
					rider: { select: { user: { select: { fullName: true } } } },
				},
				orderBy: { deliveredAt: 'asc' },
			}),
		]);
		const week = this.summarise(await this.shopEntries(shop.id, last.end));
		return {
			balance: shopBalanceView(balance),
			currentWeek: { ordersCount: week.orders, chargesPaisa: week.net },
			bills: bills.map((b) => this.billView(b)),
			payTo: await this.payTo(),
			cashWithRiders: cash.map((d) => ({
				deliveryId: d.id,
				orderId: d.orderId,
				orderNo: d.order.orderNo,
				riderName: d.rider?.user.fullName ?? '—',
				amountPaisa: Number(d.cashCollectedPaisa ?? 0n),
			})),
		};
	}

	private async myBill(user: AuthUser, billId: string) {
		const shop = await this.myShop(user);
		const bill = await this.prisma.shopBill.findFirst({ where: { id: billId, shopId: shop.id } });
		if (!bill) throw AppError.notFound('BILL_NOT_FOUND');
		return { shop, bill };
	}

	async statementLines(
		entries: Awaited<ReturnType<MoneyService['shopEntries']>>,
	): Promise<StatementLine[]> {
		const orderIds = entries
			.filter((e) => e.transaction.referenceType === 'order' && e.transaction.referenceId)
			.map((e) => e.transaction.referenceId as string);
		const orders = orderIds.length
			? await this.prisma.order.findMany({
					where: { id: { in: orderIds } },
					select: { id: true, itemsSubtotalPaisa: true },
				})
			: [];
		const itemsOf = new Map(orders.map((o) => [o.id, Number(o.itemsSubtotalPaisa)]));
		return entries.map((e) => {
			const isOrder = e.transaction.referenceType === 'order';
			return {
				at: e.createdAt.toISOString(),
				kind: e.transaction.kind,
				orderNo: isOrder ? e.transaction.memo : null,
				memo: isOrder ? null : e.transaction.memo,
				amountPaisa: (e.direction === 'DEBIT' ? 1 : -1) * Number(e.amountPaisa),
				orderItemsPaisa: isOrder ? (itemsOf.get(e.transaction.referenceId ?? '') ?? null) : null,
			};
		});
	}

	async billStatement(user: AuthUser, billId: string): Promise<BillStatementView> {
		const { shop, bill } = await this.myBill(user, billId);
		return this.statementFor(shop.id, bill);
	}

	async statementFor(shopId: string, bill: BillRow): Promise<BillStatementView> {
		const start = new Date(bill.periodStart.getTime() - 5 * 3_600_000);
		const end = new Date(bill.periodEnd.getTime() + DAY_MS - 5 * 3_600_000);
		const entries = (await this.shopEntries(shopId, start, end)).filter(
			(e) => e.transaction.kind !== 'SHOP_PAYMENT',
		);
		return { bill: this.billView(bill), lines: await this.statementLines(entries) };
	}

	/** The shop sent the money: reference (and screenshot) for staff to check. */
	async payBill(
		user: AuthUser,
		billId: string,
		body: z.output<typeof payBillBody>,
	): Promise<ShopBillView> {
		const { bill } = await this.myBill(user, billId);
		await this.rateLimit.consume(`bill-pay:${bill.shopId}`, 20, 3600);
		if (bill.status !== 'ISSUED' && bill.status !== 'PAYMENT_SUBMITTED')
			throw AppError.conflict('BILL_NOT_OPEN', 'This bill is already settled.');
		if (body.proofFileId) {
			const file = await this.prisma.file.findFirst({
				where: { id: body.proofFileId, ownerUserId: user.id },
			});
			if (!file) throw AppError.notFound('FILE_NOT_FOUND');
			if (file.purpose !== 'DEPOSIT_PROOF')
				throw AppError.unprocessable(
					'FILE_WRONG_PURPOSE',
					'Upload the screenshot as a payment proof.',
				);
		}
		const moved = await this.prisma.shopBill.updateMany({
			where: { id: bill.id, status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] } },
			data: {
				status: 'PAYMENT_SUBMITTED',
				payMethod: body.method,
				payReference: body.referenceNo,
				payProofFileId: body.proofFileId ?? null,
				paySubmittedAt: new Date(),
			},
		});
		if (moved.count !== 1)
			throw AppError.conflict('BILL_CHANGED', 'This bill just changed. Please refresh.');
		return this.billView(await this.prisma.shopBill.findUniqueOrThrow({ where: { id: bill.id } }));
	}

	// ───────────────────────────── rider cash handover ─────────────────────────────

	/** Shop (or staff) confirms the rider brought the collected cash back. */
	async confirmCashHandover(
		deliveryId: string,
		confirmedBy: string,
		shopId?: string,
		/** Staff limited to districts (empty = all) only reach deliveries there; others are 404. */
		districtIds: string[] = [],
	): Promise<void> {
		const d = await this.prisma.delivery.findFirst({
			where: {
				id: deliveryId,
				order: {
					...(shopId ? { shopId } : {}),
					...(districtIds.length ? { districtId: { in: districtIds } } : {}),
				},
			},
			select: {
				id: true,
				riderId: true,
				status: true,
				cashCollectedPaisa: true,
				cashHandedOverAt: true,
			},
		});
		if (!d) throw AppError.notFound('DELIVERY_NOT_FOUND');
		const cash = Number(d.cashCollectedPaisa ?? 0n);
		if (d.status !== 'DELIVERED' || cash <= 0 || !d.riderId)
			throw AppError.conflict('NO_CASH_TO_RETURN', 'The rider did not collect cash on this order.');
		if (d.cashHandedOverAt) return;
		await this.prisma.$transaction(async (tx) => {
			const moved = await tx.delivery.updateMany({
				where: { id: d.id, cashHandedOverAt: null },
				data: { cashHandedOverAt: new Date(), cashConfirmedBy: confirmedBy },
			});
			if (moved.count !== 1) return;
			// Never below zero, even if the figure drifted (reconciliation reports drift).
			await tx.$executeRaw`
				UPDATE rider_profiles SET cash_in_hand_paisa = GREATEST(0, cash_in_hand_paisa - ${BigInt(cash)}), updated_at = now()
				WHERE id = ${d.riderId}::uuid`;
		});
	}

	async shopConfirmCash(user: AuthUser, orderId: string): Promise<void> {
		const shop = await this.myShop(user);
		const d = await this.prisma.delivery.findFirst({
			where: { orderId, order: { shopId: shop.id } },
			select: { id: true },
		});
		if (!d) throw AppError.notFound('ORDER_NOT_FOUND');
		await this.confirmCashHandover(d.id, user.id, shop.id);
	}
}
