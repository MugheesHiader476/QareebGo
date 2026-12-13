/**
 * Shop reliability and auto-accept (doc 18 §2.1, D-095).
 *
 *  - stats(): delivered orders ever, and orders kept / dropped in the last 30 days — the same
 *    definitions the shared rule uses (packages/shared/src/orders/auto-accept.ts). Also used by
 *    the KPI dashboard.
 *  - Every night (02:00 Pakistan time) auto-accept is switched off for shops whose rate fell
 *    below 90 %; the owner gets an inbox note (event `shop.auto_accept.stopped`).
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
import { type Db, PrismaService } from '../prisma/prisma.service.js';

const REVIEW_TIMER = 'shop.auto-accept-review';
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
};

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
			  SELECT shop_id, status, confirmed_at, delivered_at, placed_at,
			         cancelled_by::text AS cancelled_by, cancel_reason_code,
			         placed_at >= now() - make_interval(days => ${AUTO_ACCEPT_RULES.windowDays}) AS recent,
			         (status = 'REJECTED'
			           OR (status = 'CANCELLED'
			               AND (cancelled_by::text = 'SHOP' OR cancel_reason_code = 'SHOP_TIMEOUT'))) AS dropped
			  FROM orders
			  WHERE shop_id = ANY(${shopIds}::uuid[])
			)
			SELECT shop_id,
			       count(*) FILTER (WHERE delivered_at IS NOT NULL) AS delivered,
			       count(*) FILTER (WHERE recent AND confirmed_at IS NOT NULL AND NOT dropped) AS kept,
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
		const s = (await this.stats([shopId], db)).get(shopId) as ShopReliability;
		return {
			allowed: autoAcceptAllowed(s),
			deliveredCount: s.deliveredCount,
			acceptanceRateBps: acceptanceRateBps(s),
			minDelivered: AUTO_ACCEPT_RULES.minDelivered,
			minAcceptanceBps: AUTO_ACCEPT_RULES.minAcceptanceBps,
		};
	}

	/** Staff switch-off (audited by the controller). Not yours to see → 404 like any other shop. */
	async staffSwitchOff(shopId: string): Promise<{ shopId: string; autoAccept: boolean }> {
		const shop = await this.prisma.shop.findUnique({
			where: { id: shopId },
			select: { id: true, ownerUserId: true, autoAccept: true },
		});
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND');
		await this.prisma.$transaction(async (tx) => {
			const changed = await tx.shop.updateMany({
				where: { id: shop.id, autoAccept: true },
				data: { autoAccept: false },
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
