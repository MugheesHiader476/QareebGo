/**
 * Nightly money checks (task 5.5; docs/plan/09 §3 invariants, adapted to D-074). Each run is
 * stored (`reconciliation_runs`) and shown in the admin Finance page. Checks:
 *   1. every ledger transaction balances, and the whole ledger sums to 0
 *   2. each account_balances row = the sum of its entries
 *   3. every delivered order with charges has exactly one posting with the snapshot amounts —
 *      missing ones are POSTED here (idempotent), wrong ones are reported
 *   4. commission revenue = Σ commission of posted orders + credits/charges
 *   5. each rider's cash in hand = cash collected − cash handed back to shops (drift is fixed)
 */
import { StaffAlertsService } from '../alerts/staff-alerts.service.js';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { ReconciliationView } from '@qareebgo/shared';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MoneyService } from './money.service.js';

const TIMER = 'money.reconcile';
type Check = { name: string; ok: boolean; detail: string; fixed: number };

/** Next 02:00 PKT (21:00 UTC). */
function nextNight(now = new Date()): Date {
	const at = new Date(now);
	at.setUTCHours(21, 0, 0, 0);
	if (at <= now) at.setUTCDate(at.getUTCDate() + 1);
	return at;
}

@Injectable()
export class ReconciliationService implements OnModuleInit {
	private readonly logger = new Logger('Reconciliation');

	constructor(
		private readonly prisma: PrismaService,
		private readonly money: MoneyService,
		private readonly timers: TimersService,
		private readonly alerts: StaffAlertsService,
	) {}

	onModuleInit(): void {
		this.timers.handle(TIMER, (job) => this.onTimer(job));
		this.timers.registerReconciler('reconciliation', async () => {
			const at = nextNight();
			await this.timers.schedule(
				{ timer: TIMER, entityId: 'all', version: Math.floor(at.getTime() / 1000) },
				at,
			);
			return 1;
		});
	}

	private async onTimer(_job: TimerJob) {
		await this.run();
		const at = nextNight();
		await this.timers.schedule(
			{ timer: TIMER, entityId: 'all', version: Math.floor(at.getTime() / 1000) },
			at,
		);
	}

	async run(): Promise<ReconciliationView> {
		const started = await this.prisma.reconciliationRun.create({ data: {} });
		const checks: Check[] = [];

		// 1. Balanced transactions and a zero-sum ledger.
		const unbalanced = await this.prisma.$queryRaw<{ n: bigint }[]>`
			SELECT count(*) AS n FROM (
				SELECT transaction_id FROM ledger_entries GROUP BY transaction_id
				HAVING sum(CASE WHEN direction = 'DEBIT' THEN amount_paisa ELSE -amount_paisa END) <> 0
			) x`;
		const [total] = await this.prisma.$queryRaw<{ s: bigint | null }[]>`
			SELECT sum(CASE WHEN direction = 'DEBIT' THEN amount_paisa ELSE -amount_paisa END) AS s FROM ledger_entries`;
		const badTxns = Number(unbalanced[0]?.n ?? 0n);
		const sum = Number(total?.s ?? 0n);
		checks.push({
			name: 'Every entry balances',
			ok: badTxns === 0 && sum === 0,
			detail:
				badTxns || sum
					? `${badTxns} unbalanced transaction(s); ledger total ${sum}`
					: 'Debits equal credits.',
			fixed: 0,
		});

		// 2. Stored balances match the entries.
		const drift = await this.prisma.$queryRaw<{ n: bigint }[]>`
			SELECT count(*) AS n FROM ledger_accounts a
			LEFT JOIN account_balances b ON b.account_id = a.id
			LEFT JOIN (
				SELECT account_id, sum(CASE WHEN direction = 'DEBIT' THEN amount_paisa ELSE -amount_paisa END) AS s
				FROM ledger_entries GROUP BY account_id
			) e ON e.account_id = a.id
			WHERE coalesce(b.balance_paisa, 0) <> coalesce(e.s, 0)`;
		const driftN = Number(drift[0]?.n ?? 0n);
		checks.push({
			name: 'Account balances match their entries',
			ok: driftN === 0,
			detail: driftN ? `${driftN} account(s) differ` : 'All balances match.',
			fixed: 0,
		});

		// 3. Delivered orders ↔ postings (post the missing ones; report wrong amounts).
		const missing = await this.prisma.$queryRaw<{ id: string }[]>`
			SELECT o.id FROM orders o
			WHERE o.status IN ('DELIVERED', 'COMPLETED', 'DISPUTED')
			  AND NOT EXISTS (SELECT 1 FROM ledger_transactions t WHERE t.idempotency_key = 'delivered:' || o.id)
			ORDER BY o.delivered_at NULLS LAST
			LIMIT 5000`;
		let posted = 0;
		for (const { id } of missing) if (await this.money.postDelivered(id)) posted += 1;
		const wrong = await this.prisma.$queryRaw<{ n: bigint }[]>`
			SELECT count(*) AS n FROM orders o
			JOIN ledger_transactions t ON t.idempotency_key = 'delivered:' || o.id
			JOIN ledger_entries e ON e.transaction_id = t.id AND e.direction = 'DEBIT'
			LEFT JOIN deliveries d ON d.order_id = o.id AND d.status = 'DELIVERED' AND o.fulfilment = 'PLATFORM_DELIVERY'
			WHERE e.amount_paisa <> o.commission_paisa + coalesce(d.platform_delivery_cut_paisa, 0)`;
		const wrongN = Number(wrong[0]?.n ?? 0n);
		checks.push({
			name: 'Every delivered order is charged once, with its snapshot amounts',
			ok: wrongN === 0,
			detail: `${posted} missing posting(s) added; ${wrongN} with different amounts.`,
			fixed: posted,
		});

		// 4. Commission revenue = commission of posted orders + adjustments.
		const [rev] = await this.prisma.$queryRaw<{ revenue: bigint | null; orders: bigint | null }[]>`
			SELECT
				(SELECT coalesce(sum(CASE WHEN e.direction = 'CREDIT' THEN e.amount_paisa ELSE -e.amount_paisa END), 0)
				   FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
				   JOIN ledger_transactions t ON t.id = e.transaction_id
				  WHERE a.code = 'PLATFORM:COMMISSION_REVENUE' AND t.kind IN ('ORDER_DELIVERED', 'SHOP_DELIVERY_COMMISSION')) AS revenue,
				(SELECT coalesce(sum(o.commission_paisa), 0) FROM orders o
				   JOIN ledger_transactions t ON t.idempotency_key = 'delivered:' || o.id) AS orders`;
		const revenue = Number(rev?.revenue ?? 0n);
		const orders = Number(rev?.orders ?? 0n);
		checks.push({
			name: 'Commission revenue = commission of delivered orders',
			ok: revenue === orders,
			detail: `revenue ${revenue} paisa, orders ${orders} paisa`,
			fixed: 0,
		});

		// 5. Rider cash in hand = collected − handed back (fix drift).
		const riders = await this.prisma.$queryRaw<{ id: string; stored: bigint; expected: bigint }[]>`
			SELECT r.id, r.cash_in_hand_paisa AS stored,
			       coalesce((SELECT sum(d.cash_collected_paisa) FROM deliveries d
			                  WHERE d.rider_id = r.id AND d.status = 'DELIVERED' AND d.cash_handed_over_at IS NULL), 0)::bigint AS expected
			FROM rider_profiles r`;
		const drifted = riders.filter((r) => r.stored !== r.expected);
		for (const r of drifted)
			await this.prisma.riderProfile.update({
				where: { id: r.id },
				data: { cashInHandPaisa: r.expected },
			});
		checks.push({
			name: 'Riders’ cash in hand = cash collected − cash returned to shops',
			// Reported as a problem once (then fixed), so staff see that the figure had drifted.
			ok: drifted.length === 0,
			detail: drifted.length ? `${drifted.length} rider figure(s) corrected` : 'All match.',
			fixed: drifted.length,
		});

		const ok = checks.every((c) => c.ok);
		const done = await this.prisma.$transaction(async (tx) => {
			const run = await tx.reconciliationRun.update({
				where: { id: started.id },
				data: { ok, checks, finishedAt: new Date() },
			});
			// Staff are told (bell + email, D-117); the email names no account, only the panel page.
			if (!ok)
				await this.alerts.raise(tx, 'RECONCILIATION_FAILED', { reconciliationRunId: run.id });
			return run;
		});
		if (!ok) this.logger.warn({ runId: done.id }, 'Money checks found problems');
		return this.view(done);
	}

	view(r: {
		id: string;
		ok: boolean;
		checks: unknown;
		startedAt: Date;
		finishedAt: Date | null;
	}): ReconciliationView {
		return {
			id: r.id,
			ok: r.ok,
			startedAt: r.startedAt.toISOString(),
			finishedAt: r.finishedAt?.toISOString() ?? null,
			checks: (r.checks as Check[]) ?? [],
		};
	}

	async latest(): Promise<ReconciliationView | null> {
		const r = await this.prisma.reconciliationRun.findFirst({ orderBy: { startedAt: 'desc' } });
		return r ? this.view(r) : null;
	}
}
