/**
 * Shop reliability and auto-accept (doc 18 §2.1, D-095).
 *
 *  - stats(): delivered orders ever, and orders kept / dropped in the last 30 days — the same
 *    definitions the shared rule uses (packages/shared/src/orders/auto-accept.ts). Also used by
 *    the KPI dashboard.
 *  - Every night (02:00 Pakistan time) auto-accept is switched off for shops whose rate fell
 *    below 90 %; the owner gets an inbox note (event `shop.auto_accept.stopped`).
 *  - Staff can switch it off too; the owner then cannot switch it back on for 30 days.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	AUTO_ACCEPT_RULES,
	type ShopReliability,
	acceptanceRateBps,
	autoAcceptAllowed,
	autoAcceptShouldStop,
} from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { OutboxService } from '../events/outbox.service.js';
import { TimersService } from '../events/timers.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

const REVIEW_TIMER = 'shop.auto-accept-review';

/**
 * Kept / dropped for one order (the rule in packages/shared/src/orders/auto-accept.ts). Select
 * `ORDER_OUTCOME_COLUMNS` in a CTE over `orders o`, then count with `KEPT` and `dropped`.
 * Shared by the auto-accept check, the nightly review and the KPI dashboard so they agree.
 */
const AUTO_ACCEPTED = Prisma.sql`EXISTS (
  SELECT 1 FROM order_events e
  WHERE e.order_id = o.id AND e.to_status = 'CONFIRMED' AND e.actor_type = 'SYSTEM')`;
export const ORDER_OUTCOME_COLUMNS = Prisma.sql`
  ${AUTO_ACCEPTED} AS auto_accepted,
  (o.status = 'REJECTED'
    OR (o.status = 'CANCELLED'
        AND (o.cancelled_by::text = 'SHOP' OR o.cancel_reason_code = 'SHOP_TIMEOUT'
             OR (${AUTO_ACCEPTED} AND o.cancelled_by::text IS DISTINCT FROM 'BUYER')))) AS dropped`;
export const KEPT = Prisma.sql`(confirmed_at IS NOT NULL AND NOT dropped
  AND (NOT auto_accepted OR delivered_at IS NOT NULL))`;
const DAY_MS = 86_400_000;
const PK_OFFSET_MS = 5 * 3_600_000;
const REVIEW_HOUR_PK = 2;

/** Next 02:00 Pakistan time after `now`. */
export function nextReviewAt(now: Date): Date {
	const pk = new Date(now.getTime() + PK_OFFSET_MS);
	const at = Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate(), REVIEW_HOUR_PK);
	const next = at <= pk.getTime() ? at + 86_400_000 : at;
	return new Date(next - PK_OFFSET_MS);
}

export type AutoAcceptCheck = {
	allowed: boolean;
	deliveredCount: number;
	acceptanceRateBps: number | null;
	minDelivered: number;
	minAcceptanceBps: number;
	staffBlockedUntil: string | null;
};

/** Staff limited to some districts see only those; others get 404 (rule 5). */
const inScope = (districtIds: readonly string[], districtId: string) =>
	districtIds.length === 0 || districtIds.includes(districtId);

@Injectable()
export class ShopReliabilityService implements OnModuleInit {
	private readonly logger = new Logger('ShopReliability');

	constructor(
		private readonly prisma: PrismaService,
		private readonly outbox: OutboxService,
		private readonly timers: TimersService,
	) {}

	onModuleInit(): void {
		this.timers.handle(REVIEW_TIMER, async () => {
			await this.reviewAutoAccept();
			await this.scheduleNextReview();
		});
		this.timers.registerReconciler('auto-accept-review', () => this.scheduleNextReview());
	}

	async scheduleNextReview(): Promise<number> {
		const at = nextReviewAt(new Date());
		await this.timers.schedule(
			{ timer: REVIEW_TIMER, entityId: 'all', version: Math.floor(at.getTime() / 1000) },
			at,
		);
		return 1;
	}

	/** Reliability per shop (shops with no orders get zeros). */
	async stats(shopIds: string[], db: Db = this.prisma): Promise<Map<string, ShopReliability>> {
		const result = new Map<string, ShopReliability>(
			shopIds.map((id) => [id, { deliveredCount: 0, keptCount: 0, droppedCount: 0 }]),
		);
		if (!shopIds.length) return result;
		const rows = await db.$queryRaw<
			{ shop_id: string; delivered: bigint; kept: bigint; dropped: bigint }[]
		>`
			WITH o AS (
			  SELECT o.shop_id, o.confirmed_at, o.delivered_at,
			         o.placed_at >= now() - make_interval(days => ${AUTO_ACCEPT_RULES.windowDays}) AS recent,
			         ${ORDER_OUTCOME_COLUMNS}
			  FROM orders o
			  WHERE o.shop_id = ANY(${shopIds}::uuid[])
			)
			SELECT shop_id,
			       count(*) FILTER (WHERE delivered_at IS NOT NULL) AS delivered,
			       count(*) FILTER (WHERE recent AND ${KEPT}) AS kept,
			       count(*) FILTER (WHERE recent AND dropped) AS dropped
			FROM o GROUP BY shop_id`;
		for (const r of rows)
			result.set(r.shop_id, {
				deliveredCount: Number(r.delivered),
				keptCount: Number(r.kept),
				droppedCount: Number(r.dropped),
			});
		return result;
	}

	async check(shopId: string, db: Db = this.prisma): Promise<AutoAcceptCheck> {
		const [s, shop] = await Promise.all([
			this.stats([shopId], db).then((m) => m.get(shopId) as ShopReliability),
			db.shop.findUnique({ where: { id: shopId }, select: { autoAcceptStaffOffAt: true } }),
		]);
		const offAt = shop?.autoAcceptStaffOffAt;
		const blockedUntil = offAt
			? new Date(offAt.getTime() + AUTO_ACCEPT_RULES.staffBlockDays * DAY_MS)
			: null;
		const blocked = !!blockedUntil && blockedUntil > new Date();
		return {
			allowed: !blocked && autoAcceptAllowed(s),
			deliveredCount: s.deliveredCount,
			acceptanceRateBps: acceptanceRateBps(s),
			minDelivered: AUTO_ACCEPT_RULES.minDelivered,
			minAcceptanceBps: AUTO_ACCEPT_RULES.minAcceptanceBps,
			staffBlockedUntil: blocked ? (blockedUntil as Date).toISOString() : null,
		};
	}

	/**
	 * Staff switch-off (audited by the controller). Also blocks the owner from switching it back on
	 * for 30 days. A shop outside the staff member's districts → 404 like a missing one.
	 */
	async staffSwitchOff(
		shopId: string,
		districtIds: readonly string[],
	): Promise<{ shopId: string; autoAccept: boolean }> {
		const shop = await this.prisma.shop.findUnique({
			where: { id: shopId },
			select: { id: true, ownerUserId: true, districtId: true },
		});
		if (!shop || !inScope(districtIds, shop.districtId)) throw AppError.notFound('SHOP_NOT_FOUND');
		await this.prisma.$transaction(async (tx) => {
			const changed = await tx.shop.updateMany({
				where: { id: shop.id, autoAccept: true },
				data: { autoAccept: false, autoAcceptStaffOffAt: new Date() },
			});
			if (changed.count !== 1) return; // already off: nothing to tell the owner
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: 'shop.auto_accept.stopped',
				payload: { shopId: shop.id, userId: shop.ownerUserId, by: 'ADMIN' },
			});
		});
		return { shopId: shop.id, autoAccept: false };
	}

	/** Nightly: switch auto-accept off where the rate fell below the bar. Returns how many. */
	async reviewAutoAccept(): Promise<number> {
		const on = await this.prisma.shop.findMany({
			where: { autoAccept: true },
			select: { id: true, ownerUserId: true },
		});
		const stats = await this.stats(on.map((s) => s.id));
		let stopped = 0;
		for (const shop of on) {
			const s = stats.get(shop.id) as ShopReliability;
			if (!autoAcceptShouldStop(s)) continue;
			await this.prisma.$transaction(async (tx) => {
				const changed = await tx.shop.updateMany({
					where: { id: shop.id, autoAccept: true },
					data: { autoAccept: false },
				});
				if (changed.count !== 1) return;
				stopped++;
				await this.outbox.add(tx, {
					aggregateType: 'shop',
					aggregateId: shop.id,
					eventType: 'shop.auto_accept.stopped',
					payload: {
						shopId: shop.id,
						userId: shop.ownerUserId,
						by: 'SYSTEM',
						acceptanceRateBps: acceptanceRateBps(s),
					},
				});
			});
		}
		if (stopped) this.logger.log({ stopped }, 'Auto-accept switched off below the bar');
		return stopped;
	}
}
