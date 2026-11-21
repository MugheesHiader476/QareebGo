/**
 * Double-entry ledger (task 5.1; docs/plan/09 §3). The ONLY place money rows are written:
 *  - one transaction = ≥ 2 entries whose debits equal credits (checked here AND by a deferred
 *    database trigger at commit); rows are append-only (database triggers refuse UPDATE/DELETE);
 *  - every posting has an idempotency key — posting the same event twice changes nothing;
 *  - balances live in `account_balances`, maintained by a trigger (debit-positive).
 * Corrections are new transactions, never edits (CLAUDE.md rule 4).
 */
import { Injectable } from '@nestjs/common';
import { isBalanced, type LedgerLine, type LedgerTransactionKind } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

type AccountSpec = {
	ownerType: 'PLATFORM' | 'SHOP' | 'RIDER';
	ownerId: string | null;
	type: 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE';
};

/** What each account code means (shop accounts are created the first time they are used). */
function specFor(code: string): AccountSpec {
	const shop = /^SHOP:([0-9a-f-]{36}):PAYABLE$/i.exec(code);
	if (shop) return { ownerType: 'SHOP', ownerId: shop[1] as string, type: 'LIABILITY' };
	const platform: Record<string, AccountSpec['type']> = {
		'PLATFORM:CASH': 'ASSET',
		'PLATFORM:COMMISSION_REVENUE': 'REVENUE',
		'PLATFORM:DELIVERY_REVENUE': 'REVENUE',
		'PLATFORM:ORDER_CLEARING': 'LIABILITY',
		'PLATFORM:REFUNDS_EXPENSE': 'EXPENSE',
	};
	const type = platform[code];
	if (!type) throw new Error(`Unknown ledger account ${code}`);
	return { ownerType: 'PLATFORM', ownerId: null, type };
}

export type Posting = {
	kind: LedgerTransactionKind;
	idempotencyKey: string;
	referenceType?: string;
	referenceId?: string;
	memo?: string;
	createdBy?: string | null;
	lines: LedgerLine[];
};

@Injectable()
export class LedgerService {
	constructor(private readonly prisma: PrismaService) {}

	private async account(db: Db, code: string): Promise<string> {
		const spec = specFor(code);
		const row = await db.ledgerAccount.upsert({
			where: { code },
			create: { code, ownerType: spec.ownerType, ownerId: spec.ownerId, type: spec.type },
			update: {},
			select: { id: true },
		});
		return row.id;
	}

	/**
	 * Posts inside the caller's transaction (or its own). Returns the transaction id, or the id of
	 * the earlier one when this idempotency key was already posted.
	 */
	async post(posting: Posting, db?: Db): Promise<{ id: string; created: boolean }> {
		if (!isBalanced(posting.lines))
			throw AppError.unprocessable('LEDGER_UNBALANCED', 'This money entry does not balance.');
		const run = async (tx: Db) => {
			const existing = await tx.ledgerTransaction.findUnique({
				where: { idempotencyKey: posting.idempotencyKey },
				select: { id: true },
			});
			if (existing) return { id: existing.id, created: false };
			const accounts = new Map<string, string>();
			for (const l of posting.lines)
				if (!accounts.has(l.account)) accounts.set(l.account, await this.account(tx, l.account));
			const txn = await tx.ledgerTransaction.create({
				data: {
					kind: posting.kind,
					idempotencyKey: posting.idempotencyKey,
					referenceType: posting.referenceType ?? null,
					referenceId: posting.referenceId ?? null,
					memo: posting.memo ?? null,
					createdBy: posting.createdBy ?? null,
					entries: {
						create: posting.lines.map((l) => ({
							accountId: accounts.get(l.account) as string,
							direction: l.direction,
							amountPaisa: BigInt(l.amountPaisa),
						})),
					},
				},
				select: { id: true },
			});
			return { id: txn.id, created: true };
		};
		if (db) return run(db);
		try {
			return await this.prisma.$transaction(run);
		} catch (error) {
			// Two workers posting the same event at once: the unique key decides; return the winner.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
				const row = await this.prisma.ledgerTransaction.findUniqueOrThrow({
					where: { idempotencyKey: posting.idempotencyKey },
					select: { id: true },
				});
				return { id: row.id, created: false };
			}
			throw error;
		}
	}

	/** Debit-positive balance of one account (0 if it was never used). */
	async balance(code: string, db: Db = this.prisma): Promise<number> {
		const row = await db.ledgerAccount.findUnique({
			where: { code },
			select: { balance: { select: { balancePaisa: true } } },
		});
		return Number(row?.balance?.balancePaisa ?? 0n);
	}
}
