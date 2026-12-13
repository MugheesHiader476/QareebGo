/**
 * Money trail for staff (D-100): every ledger transaction in plain words, and where one order's
 * money stands (commission per item, postings, weekly bill).
 *
 *  - Read-only: the ledger stays append-only; this only reads it.
 *  - Staff limited to some districts see only transactions that touch a shop in those districts
 *    (platform-only rows, which have no shop, are shown to all-district staff only).
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminTransactionsPage,
	LEDGER_ACCOUNTS,
	type LedgerTransactionView,
	type OrderMoneyTrail,
	pakistanDate,
} from '@qareebgo/shared';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const PLATFORM_LABELS: Record<string, string> = {
	[LEDGER_ACCOUNTS.commission]: 'QareebGo commission',
	[LEDGER_ACCOUNTS.delivery]: 'QareebGo delivery share',
	[LEDGER_ACCOUNTS.cash]: 'QareebGo cash',
	'PLATFORM:ORDER_CLEARING': 'Order clearing',
	'PLATFORM:REFUNDS_EXPENSE': 'Refunds and credits',
};

/** Revenue effect of a line: a credit to a revenue account earns, a debit gives back. */
const earned = (direction: 'DEBIT' | 'CREDIT', amount: number) =>
	direction === 'CREDIT' ? amount : -amount;

const decodeOffset = (cursor?: string) => {
	const n = Number(cursor);
	return Number.isInteger(n) && n > 0 ? Math.min(n, 100_000) : 0;
};

type TxFilter = {
	from?: string;
	to?: string;
	kind?: string;
	shopId?: string;
	scope: readonly string[];
};

@Injectable()
export class MoneyTrailService {
	constructor(private readonly prisma: PrismaService) {}

	/** WHERE for ledger_transactions `t` (filters + district scope). */
	private where(f: TxFilter): Prisma.Sql {
		const parts: Prisma.Sql[] = [Prisma.sql`true`];
		if (f.from)
			parts.push(Prisma.sql`(t.created_at AT TIME ZONE 'Asia/Karachi')::date >= ${f.from}::date`);
		if (f.to)
			parts.push(Prisma.sql`(t.created_at AT TIME ZONE 'Asia/Karachi')::date <= ${f.to}::date`);
		if (f.kind) parts.push(Prisma.sql`t.kind::text = ${f.kind}`);
		if (f.shopId)
			parts.push(Prisma.sql`EXISTS (SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
				WHERE e.transaction_id = t.id AND a.owner_type = 'SHOP' AND a.owner_id = ${f.shopId}::uuid)`);
		if (f.scope.length)
			parts.push(Prisma.sql`EXISTS (SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
				JOIN shops s ON s.id = a.owner_id
				WHERE e.transaction_id = t.id AND a.owner_type = 'SHOP'
				  AND s.district_id = ANY(${[...f.scope]}::uuid[]))`);
		return Prisma.join(parts, ' AND ');
	}

	async list(
		admin: AuthAdmin,
		q: {
			from?: string;
			to?: string;
			kind?: string;
			shopId?: string;
			limit: number;
			cursor?: string;
		},
	): Promise<AdminTransactionsPage> {
		const f: TxFilter = { ...q, scope: admin.districtIds };
		const offset = decodeOffset(q.cursor);
		const where = this.where(f);
		const [rows, [totals]] = await Promise.all([
			this.prisma.$queryRaw<{ id: string }[]>`
				SELECT t.id FROM ledger_transactions t WHERE ${where}
				ORDER BY t.created_at DESC, t.id DESC
				LIMIT ${q.limit + 1} OFFSET ${offset}`,
			this.prisma.$queryRaw<
				{ count: bigint; commission: bigint; delivery: bigint; payments: bigint }[]
			>`
				SELECT count(DISTINCT t.id) AS count,
				  coalesce(sum(CASE WHEN a.code = ${LEDGER_ACCOUNTS.commission}
				    THEN CASE WHEN e.direction = 'CREDIT' THEN e.amount_paisa ELSE -e.amount_paisa END END), 0)::bigint AS commission,
				  coalesce(sum(CASE WHEN a.code = ${LEDGER_ACCOUNTS.delivery}
				    THEN CASE WHEN e.direction = 'CREDIT' THEN e.amount_paisa ELSE -e.amount_paisa END END), 0)::bigint AS delivery,
				  coalesce(sum(CASE WHEN t.kind = 'SHOP_PAYMENT' AND a.owner_type = 'SHOP' AND e.direction = 'CREDIT'
				    THEN e.amount_paisa END), 0)::bigint AS payments
				FROM ledger_transactions t
				JOIN ledger_entries e ON e.transaction_id = t.id
				JOIN ledger_accounts a ON a.id = e.account_id
				WHERE ${where}`,
		]);
		const page = rows.slice(0, q.limit);
		return {
			items: await this.views(page.map((r) => r.id)),
			nextCursor: rows.length > q.limit ? String(offset + q.limit) : null,
			totals: {
				count: Number(totals?.count ?? 0),
				commissionPaisa: Number(totals?.commission ?? 0),
				deliveryCutPaisa: Number(totals?.delivery ?? 0),
				shopPaymentsPaisa: Number(totals?.payments ?? 0),
			},
		};
	}

	/** Every matching transaction for the CSV (capped; staff narrow the dates for more). */
	async all(admin: AuthAdmin, q: { from?: string; to?: string; kind?: string; shopId?: string }) {
		const rows = await this.prisma.$queryRaw<{ id: string }[]>`
			SELECT t.id FROM ledger_transactions t WHERE ${this.where({ ...q, scope: admin.districtIds })}
			ORDER BY t.created_at DESC, t.id DESC LIMIT 20000`;
		return this.views(rows.map((r) => r.id));
	}

	/** Transactions in the given order, with labels, shop, order and staff names. */
	async views(ids: string[]): Promise<LedgerTransactionView[]> {
		if (!ids.length) return [];
		const txs = await this.prisma.ledgerTransaction.findMany({
			where: { id: { in: ids } },
			include: {
				entries: {
					include: { account: true },
					orderBy: [{ direction: 'asc' }, { amountPaisa: 'desc' }],
				},
			},
		});
		const shopIds = new Set<string>();
		for (const t of txs)
			for (const e of t.entries)
				if (e.account.ownerType === 'SHOP' && e.account.ownerId) shopIds.add(e.account.ownerId);
		const orderRefs = txs.filter((t) => t.referenceType === 'order' && t.referenceId);
		const ticketRefs = txs.filter((t) => t.referenceType === 'ticket' && t.referenceId);
		const staffIds = [...new Set(txs.map((t) => t.createdBy).filter((x): x is string => !!x))];
		const [shops, orders, tickets, staff] = await Promise.all([
			this.prisma.shop.findMany({
				where: { id: { in: [...shopIds] } },
				select: { id: true, name: true },
			}),
			this.prisma.order.findMany({
				where: { id: { in: orderRefs.map((t) => t.referenceId as string) } },
				select: { id: true, orderNo: true },
			}),
			this.prisma.ticket.findMany({
				where: { id: { in: ticketRefs.map((t) => t.referenceId as string) } },
				select: { id: true, order: { select: { id: true, orderNo: true } } },
			}),
			this.prisma.adminUser.findMany({
				where: { id: { in: staffIds } },
				select: { id: true, fullName: true },
			}),
		]);
		const shopName = new Map(shops.map((s) => [s.id, s.name]));
		const orderById = new Map(orders.map((o) => [o.id, o]));
		const orderByTicket = new Map(tickets.map((t) => [t.id, t.order]));
		const staffName = new Map(staff.map((s) => [s.id, s.fullName]));
		const byId = new Map(txs.map((t) => [t.id, t]));
		return ids
			.map((id) => byId.get(id))
			.filter((t) => t !== undefined)
			.map((t) => {
				let commission = 0;
				let delivery = 0;
				let amount = 0;
				let shop: { id: string; name: string } | null = null;
				const lines = t.entries.map((e) => {
					const value = Number(e.amountPaisa);
					if (e.direction === 'DEBIT') amount += value;
					if (e.account.code === LEDGER_ACCOUNTS.commission)
						commission += earned(e.direction, value);
					if (e.account.code === LEDGER_ACCOUNTS.delivery) delivery += earned(e.direction, value);
					let label = PLATFORM_LABELS[e.account.code] ?? e.account.code;
					if (e.account.ownerType === 'SHOP' && e.account.ownerId) {
						const name = shopName.get(e.account.ownerId) ?? 'Shop';
						shop ??= { id: e.account.ownerId, name };
						label = `Shop: ${name}`;
					} else if (e.account.ownerType === 'RIDER') label = 'Rider';
					return {
						account: e.account.code,
						label,
						direction: e.direction,
						amountPaisa: value,
					};
				});
				const order =
					t.referenceType === 'order' && t.referenceId
						? (orderById.get(t.referenceId) ?? null)
						: t.referenceType === 'ticket' && t.referenceId
							? (orderByTicket.get(t.referenceId) ?? null)
							: null;
				return {
					id: t.id,
					kind: t.kind,
					at: t.createdAt.toISOString(),
					memo: t.memo,
					amountPaisa: amount,
					commissionPaisa: commission,
					deliveryCutPaisa: delivery,
					shop,
					order: order ? { id: order.id, orderNo: order.orderNo } : null,
					byStaff: t.createdBy ? (staffName.get(t.createdBy) ?? 'Staff') : null,
					lines,
				};
			});
	}

	/** Where one order's money stands. The caller has already checked the order is in scope. */
	async orderTrail(orderId: string): Promise<OrderMoneyTrail> {
		const o = await this.prisma.order.findUnique({
			where: { id: orderId },
			select: {
				id: true,
				shopId: true,
				status: true,
				fulfilment: true,
				commissionPaisa: true,
				items: {
					select: {
						productId: true,
						nameSnapshot: true,
						lineTotalPaisa: true,
						commissionBps: true,
						commissionPaisa: true,
					},
				},
				delivery: {
					select: { status: true, riderFeePaisa: true, platformDeliveryCutPaisa: true },
				},
			},
		});
		if (!o) throw AppError.notFound('ORDER_NOT_FOUND');
		const tickets = await this.prisma.ticket.findMany({
			where: { orderId },
			select: { id: true },
		});
		const postingRows = await this.prisma.ledgerTransaction.findMany({
			where: {
				OR: [
					{ referenceType: 'order', referenceId: orderId },
					...(tickets.length
						? [{ referenceType: 'ticket', referenceId: { in: tickets.map((t) => t.id) } }]
						: []),
				],
			},
			select: { id: true, createdAt: true, referenceType: true },
			orderBy: { createdAt: 'asc' },
		});
		const postings = await this.views(postingRows.map((p) => p.id));
		const charge = postingRows.find((p) => p.referenceType === 'order');
		const riderJob = o.fulfilment === 'PLATFORM_DELIVERY' && !!o.delivery;
		const deliveryCut = riderJob ? Number(o.delivery?.platformDeliveryCutPaisa ?? 0n) : 0;
		const commission = Number(o.commissionPaisa);
		const ended = ['CANCELLED', 'REJECTED'].includes(o.status);
		// The bill whose week holds the day the charge was posted (Pakistan date).
		const day = charge ? pakistanDate(charge.createdAt) : null;
		const bill = day
			? await this.prisma.shopBill.findFirst({
					where: {
						shopId: o.shopId,
						periodStart: { lte: new Date(`${day}T00:00:00Z`) },
						periodEnd: { gte: new Date(`${day}T00:00:00Z`) },
					},
				})
			: null;
		return {
			state: charge ? 'CHARGED' : ended ? 'NONE' : 'NOT_YET',
			items: o.items.map((i) => ({
				productId: i.productId,
				name: i.nameSnapshot,
				lineTotalPaisa: Number(i.lineTotalPaisa),
				commissionBps: i.commissionBps,
				commissionPaisa: Number(i.commissionPaisa),
			})),
			commissionPaisa: commission,
			deliveryCutPaisa: deliveryCut,
			riderFeePaisa: riderJob ? Number(o.delivery?.riderFeePaisa ?? 0n) : null,
			qareebgoEarnsPaisa: ended ? 0 : commission + deliveryCut,
			postings,
			bill: bill
				? {
						id: bill.id,
						periodStart: bill.periodStart.toISOString().slice(0, 10),
						periodEnd: bill.periodEnd.toISOString().slice(0, 10),
						status: bill.status,
						amountPaisa: Number(bill.amountPaisa),
					}
				: null,
		};
	}
}
