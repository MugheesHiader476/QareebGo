/**
 * Staff side of money (tasks 5.4–5.5): bills list, confirm / reject a payment, waive a bill,
 * credit or charge a shop with a reason, finance report + CSV. The owner approves alone
 * (D-074) — no second approver. Every action is audit-logged by the controller.
 */
import { Injectable } from '@nestjs/common';
import {
	type confirmBillBody,
	type FinanceReport,
	LEDGER_ACCOUNTS,
	type shopAdjustmentBody,
	toCsv,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { OutboxService } from '../events/outbox.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { LedgerService } from './ledger.service.js';
import { MoneyService } from './money.service.js';

const pkStart = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() - 5 * 3_600_000);
const pkEnd = (d: string) => new Date(pkStart(d).getTime() + 86_400_000);
const pkToday = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

@Injectable()
export class AdminMoneyService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly ledger: LedgerService,
		private readonly money: MoneyService,
		private readonly outbox: OutboxService,
	) {}

	private shopScope(admin: AuthAdmin): Prisma.ShopWhereInput {
		return admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {};
	}

	async bills(
		admin: AuthAdmin,
		q: { status?: string; overdue?: string; districtId?: string; limit: number; cursor?: string },
	) {
		const rows = await this.prisma.shopBill.findMany({
			where: {
				shop: { ...this.shopScope(admin), ...(q.districtId ? { districtId: q.districtId } : {}) },
				...(q.status ? { status: q.status as never } : {}),
				...(q.overdue === 'true'
					? {
							status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] },
							dueDate: { lt: new Date(`${pkToday()}T00:00:00Z`) },
						}
					: {}),
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: {
				shop: { select: { id: true, name: true, district: { select: { nameEn: true } } } },
			},
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		const items = [];
		for (const b of page)
			items.push({
				...this.money.billView(b),
				shopId: b.shop.id,
				shopName: b.shop.name,
				districtName: b.shop.district.nameEn,
				shopBalancePaisa: await this.ledger.balance(LEDGER_ACCOUNTS.shopPayable(b.shop.id)),
			});
		return { items, nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null };
	}

	private async bill(admin: AuthAdmin, id: string) {
		const b = await this.prisma.shopBill.findFirst({
			where: { id, shop: this.shopScope(admin) },
			include: { shop: true },
		});
		if (!b) throw AppError.notFound('BILL_NOT_FOUND');
		return b;
	}

	async billDetail(admin: AuthAdmin, id: string) {
		const b = await this.bill(admin, id);
		return {
			...(await this.money.statementFor(b.shopId, b)),
			shop: { id: b.shop.id, name: b.shop.name },
			shopBalancePaisa: await this.ledger.balance(LEDGER_ACCOUNTS.shopPayable(b.shopId)),
			proofFileId: b.payProofFileId,
		};
	}

	/** Money arrived: posts the payment (part payments leave the rest owed) and closes the bill. */
	async confirm(admin: AuthAdmin, id: string, body: z.output<typeof confirmBillBody>) {
		const b = await this.bill(admin, id);
		if (b.status !== 'ISSUED' && b.status !== 'PAYMENT_SUBMITTED')
			throw AppError.conflict('BILL_NOT_OPEN', 'This bill is already settled.');
		await this.prisma.$transaction(async (tx) => {
			const moved = await tx.shopBill.updateMany({
				where: { id: b.id, status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] } },
				data: {
					status: 'PAID',
					paidAt: new Date(),
					paidAmountPaisa: BigInt(body.amountPaisa),
					confirmedBy: admin.id,
					note: body.note ?? null,
				},
			});
			if (moved.count !== 1)
				throw AppError.conflict('BILL_CHANGED', 'This bill just changed. Please reload.');
			await this.ledger.post(
				{
					kind: 'SHOP_PAYMENT',
					idempotencyKey: `bill-paid:${b.id}`,
					referenceType: 'shop_bill',
					referenceId: b.id,
					memo: `Bill ${b.periodStart.toISOString().slice(0, 10)}${b.payReference ? ` · ref ${b.payReference}` : ''}`,
					createdBy: admin.id,
					lines: [
						{ account: LEDGER_ACCOUNTS.cash, direction: 'DEBIT', amountPaisa: body.amountPaisa },
						{
							account: LEDGER_ACCOUNTS.shopPayable(b.shopId),
							direction: 'CREDIT',
							amountPaisa: body.amountPaisa,
						},
					],
				},
				tx,
			);
			await this.outbox.add(tx, {
				aggregateType: 'shop_bill',
				aggregateId: b.id,
				eventType: 'bill.paid',
				payload: { billId: b.id, shopId: b.shopId, amountPaisa: body.amountPaisa },
			});
		});
		return this.billDetail(admin, id);
	}

	/** The reference did not match a payment: back to "to pay", the shop is told why. */
	async rejectPayment(admin: AuthAdmin, id: string, reason: string) {
		const b = await this.bill(admin, id);
		if (b.status !== 'PAYMENT_SUBMITTED')
			throw AppError.conflict('BILL_NOT_SUBMITTED', 'No payment was sent for this bill.');
		await this.prisma.$transaction(async (tx) => {
			// Conditional: a payment confirmed at the same moment must not be reopened.
			const moved = await tx.shopBill.updateMany({
				where: { id: b.id, status: 'PAYMENT_SUBMITTED' },
				data: {
					status: 'ISSUED',
					note: reason,
					payReference: null,
					paySubmittedAt: null,
					payProofFileId: null,
				},
			});
			if (moved.count !== 1)
				throw AppError.conflict('BILL_CHANGED', 'This bill just changed. Please reload.');
			await this.outbox.add(tx, {
				aggregateType: 'shop_bill',
				aggregateId: b.id,
				eventType: 'bill.payment_rejected',
				payload: { billId: b.id, shopId: b.shopId, reason },
			});
		});
		return this.billDetail(admin, id);
	}

	/** Forgive a bill: a credit of the same amount (never an edit), bill marked WAIVED. */
	async waive(admin: AuthAdmin, id: string, reason: string) {
		const b = await this.bill(admin, id);
		if (b.status === 'PAID' || b.status === 'WAIVED')
			throw AppError.conflict('BILL_NOT_OPEN', 'This bill is already settled.');
		await this.prisma.$transaction(async (tx) => {
			// Conditional: a bill paid at the same moment must not also be credited.
			const moved = await tx.shopBill.updateMany({
				where: { id: b.id, status: { in: ['ISSUED', 'PAYMENT_SUBMITTED'] } },
				data: { status: 'WAIVED', note: reason, confirmedBy: admin.id },
			});
			if (moved.count !== 1)
				throw AppError.conflict('BILL_CHANGED', 'This bill just changed. Please reload.');
			const amount = Number(b.amountPaisa);
			if (amount > 0)
				await this.ledger.post(
					{
						kind: 'ADJUSTMENT',
						idempotencyKey: `bill-waived:${b.id}`,
						referenceType: 'shop_bill',
						referenceId: b.id,
						memo: `Bill waived: ${reason}`,
						createdBy: admin.id,
						lines: [
							{ account: LEDGER_ACCOUNTS.commission, direction: 'DEBIT', amountPaisa: amount },
							{
								account: LEDGER_ACCOUNTS.shopPayable(b.shopId),
								direction: 'CREDIT',
								amountPaisa: amount,
							},
						],
					},
					tx,
				);
		});
		return this.billDetail(admin, id);
	}

	/** Credit (e.g. after a complaint) or extra charge to one shop, with a reason. */
	async adjust(
		admin: AuthAdmin,
		shopId: string,
		body: z.output<typeof shopAdjustmentBody>,
		key: string,
		db?: Db,
	) {
		const shop = await (db ?? this.prisma).shop.findFirst({
			where: { id: shopId, ...this.shopScope(admin) },
			select: { id: true },
		});
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND');
		const credit = body.direction === 'CREDIT';
		await this.ledger.post(
			{
				kind: 'ADJUSTMENT',
				idempotencyKey: key,
				referenceType: body.ticketId ? 'ticket' : 'shop',
				referenceId: body.ticketId ?? shopId,
				memo: body.reason,
				createdBy: admin.id,
				lines: [
					{
						account: LEDGER_ACCOUNTS.commission,
						direction: credit ? 'DEBIT' : 'CREDIT',
						amountPaisa: body.amountPaisa,
					},
					{
						account: LEDGER_ACCOUNTS.shopPayable(shopId),
						direction: credit ? 'CREDIT' : 'DEBIT',
						amountPaisa: body.amountPaisa,
					},
				],
			},
			db,
		);
		return { balancePaisa: await this.ledger.balance(LEDGER_ACCOUNTS.shopPayable(shopId), db) };
	}

	async report(
		admin: AuthAdmin,
		q: { from: string; to: string; districtId?: string },
	): Promise<FinanceReport> {
		if (q.from > q.to)
			throw AppError.badRequest('BAD_RANGE', 'The start date is after the end date.');
		const from = pkStart(q.from);
		const to = pkEnd(q.to);
		const districts = [...admin.districtIds, ...(q.districtId ? [q.districtId] : [])];
		const shopFilter = districts.length ? districts : null;
		const rows = await this.prisma.$queryRaw<
			{
				shop_id: string;
				shop_name: string;
				kind: string;
				code: string;
				direction: string;
				amount: bigint;
				n: bigint;
			}[]
		>`
			SELECT s.id AS shop_id, s.name AS shop_name, t.kind::text AS kind, a2.code, e2.direction::text AS direction,
			       sum(e2.amount_paisa) AS amount, count(DISTINCT t.id) AS n
			FROM ledger_transactions t
			JOIN ledger_entries e ON e.transaction_id = t.id
			JOIN ledger_accounts a ON a.id = e.account_id AND a.owner_type = 'SHOP'
			JOIN shops s ON s.id = a.owner_id
			JOIN ledger_entries e2 ON e2.transaction_id = t.id AND e2.account_id <> e.account_id
			JOIN ledger_accounts a2 ON a2.id = e2.account_id
			WHERE t.created_at >= ${from} AND t.created_at < ${to}
			  AND (${shopFilter}::uuid[] IS NULL OR s.district_id = ANY(${shopFilter}::uuid[]))
			GROUP BY s.id, s.name, t.kind, a2.code, e2.direction`;
		const byShop = new Map<string, FinanceReport['byShop'][number]>();
		let commission = 0;
		let delivery = 0;
		let credits = 0;
		let collected = 0;
		let ordersDelivered = 0;
		for (const r of rows) {
			const amount = Number(r.amount);
			const row = byShop.get(r.shop_id) ?? {
				shopId: r.shop_id,
				shopName: r.shop_name,
				orders: 0,
				commissionPaisa: 0,
				deliveryCutPaisa: 0,
				balancePaisa: 0,
			};
			const isOrder = r.kind === 'ORDER_DELIVERED' || r.kind === 'SHOP_DELIVERY_COMMISSION';
			if (isOrder && r.code === LEDGER_ACCOUNTS.commission) {
				row.commissionPaisa += amount;
				row.orders += Number(r.n);
				commission += amount;
				ordersDelivered += Number(r.n);
			} else if (isOrder && r.code === LEDGER_ACCOUNTS.delivery) {
				row.deliveryCutPaisa += amount;
				delivery += amount;
			} else if (r.kind === 'SHOP_PAYMENT') {
				collected += amount;
			} else if (r.kind === 'ADJUSTMENT') {
				credits += r.direction === 'DEBIT' ? amount : -amount;
			}
			byShop.set(r.shop_id, row);
		}
		for (const row of byShop.values())
			row.balancePaisa = await this.ledger.balance(LEDGER_ACCOUNTS.shopPayable(row.shopId));
		const [sales] = await this.prisma.$queryRaw<{ n: bigint; s: bigint | null }[]>`
			SELECT count(*) AS n, sum(o.items_subtotal_paisa) AS s FROM orders o
			WHERE o.delivered_at >= ${from} AND o.delivered_at < ${to}
			  AND (${shopFilter}::uuid[] IS NULL OR o.district_id = ANY(${shopFilter}::uuid[]))`;
		const [outstanding] = await this.prisma.$queryRaw<{ s: bigint | null }[]>`
			SELECT sum(GREATEST(b.balance_paisa, 0)) AS s FROM account_balances b
			JOIN ledger_accounts a ON a.id = b.account_id AND a.owner_type = 'SHOP'
			JOIN shops s ON s.id = a.owner_id
			WHERE (${shopFilter}::uuid[] IS NULL OR s.district_id = ANY(${shopFilter}::uuid[]))`;
		const riderCash = await this.prisma.$queryRaw<
			{ id: string; name: string | null; cash: bigint; oldest: Date | null }[]
		>`
			SELECT r.id, u.full_name AS name, r.cash_in_hand_paisa AS cash,
			       (SELECT min(d.delivered_at) FROM deliveries d
			         WHERE d.rider_id = r.id AND d.status = 'DELIVERED' AND d.cash_collected_paisa > 0 AND d.cash_handed_over_at IS NULL) AS oldest
			FROM rider_profiles r JOIN users u ON u.id = r.user_id
			WHERE r.cash_in_hand_paisa > 0
			  AND (${shopFilter}::uuid[] IS NULL OR r.district_id = ANY(${shopFilter}::uuid[]))
			ORDER BY oldest NULLS LAST`;
		return {
			from: q.from,
			to: q.to,
			ordersDelivered: Math.max(ordersDelivered, Number(sales?.n ?? 0n)),
			itemsSalesPaisa: Number(sales?.s ?? 0n),
			commissionPaisa: commission,
			deliveryCutPaisa: delivery,
			creditsPaisa: credits,
			collectedPaisa: collected,
			outstandingPaisa: Number(outstanding?.s ?? 0n),
			byShop: [...byShop.values()].sort((a, b) => b.commissionPaisa - a.commissionPaisa),
			riderCash: riderCash.map((r) => ({
				riderId: r.id,
				riderName: r.name,
				cashInHandPaisa: Number(r.cash),
				oldestSince: r.oldest?.toISOString() ?? null,
			})),
		};
	}

	reportCsv(report: FinanceReport): string {
		const rs = (p: number) => (p / 100).toFixed(2);
		return toCsv([
			['QareebGo finance report', `${report.from} to ${report.to}`],
			['Orders delivered', report.ordersDelivered],
			['Item sales (Rs)', rs(report.itemsSalesPaisa)],
			['Commission (Rs)', rs(report.commissionPaisa)],
			['Delivery cut (Rs)', rs(report.deliveryCutPaisa)],
			['Credits (Rs)', rs(report.creditsPaisa)],
			['Collected from shops (Rs)', rs(report.collectedPaisa)],
			['Outstanding now (Rs)', rs(report.outstandingPaisa)],
			[],
			['Shop', 'Orders', 'Commission (Rs)', 'Delivery cut (Rs)', 'Balance owed now (Rs)'],
			...report.byShop.map((s) => [
				s.shopName,
				s.orders,
				rs(s.commissionPaisa),
				rs(s.deliveryCutPaisa),
				rs(s.balancePaisa),
			]),
		]);
	}
}
