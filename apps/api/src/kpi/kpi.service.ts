/**
 * Admin KPI dashboard (doc 18 §2.6, D-097).
 *
 *  - rollup(days): rebuilds `kpi_daily` for those Pakistan days from orders, deliveries and tickets
 *    (read-only on those tables; this module owns only `kpi_daily`). Idempotent: the days' rows are
 *    replaced in one transaction.
 *  - The worker rebuilds the last 31 days every hour (a timer per hour, re-created by the
 *    reconciler if Redis lost it), so late deliveries and complaints reach the day the order was
 *    placed, and the first run fills the whole range. Rebuilds take a lock so two never overlap.
 *  - "Kept / dropped" use the same rule as auto-accept (D-095), so the two never disagree.
 *  - Staff limited to some districts see only those districts.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	KPI_MAX_DAYS,
	type KpiCounts,
	type KpiDay,
	type KpiResponse,
	type KpiShopsResponse,
	pakistanDate,
} from '@qareebgo/shared';
import { TimersService } from '../events/timers.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { KEPT, ORDER_OUTCOME_COLUMNS } from '../shops/reliability.service.js';
import { shopHolidayView } from '../shops/shop-access.js';
import { AppError } from '../common/app-error.js';

const ROLLUP_TIMER = 'kpi.rollup';
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Advisory lock key for rebuilds (any fixed number; only this module uses it). */
const ROLLUP_LOCK = 970_097;

type KpiFilter = { days: number; districtId?: string; scope: readonly string[] };

/**
 * Districts to show: null = all. A district outside the staff member's scope → 404 (rule 5).
 */
function districtsOf(q: KpiFilter): string[] | null {
	if (q.districtId) {
		if (q.scope.length && !q.scope.includes(q.districtId))
			throw AppError.notFound('DISTRICT_NOT_FOUND');
		return [q.districtId];
	}
	return q.scope.length ? [...q.scope] : null;
}
const districtSql = (column: Prisma.Sql, districts: string[] | null) =>
	districts ? Prisma.sql`AND ${column} = ANY(${districts}::uuid[])` : Prisma.empty;

/** Pakistan day `offset` days before `at` (0 = today). */
const pkDayBefore = (at: Date, offset: number) =>
	pakistanDate(new Date(at.getTime() - offset * DAY_MS));
const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const ratio = (top: number, bottom: number) =>
	bottom === 0 ? null : Math.floor((top * 10_000) / bottom);

type Raw = {
	ordersPlaced: number;
	gmvDeliveredPaisa: number;
	keptCount: number;
	droppedCount: number;
	missedCount: number;
	deliveredCount: number;
	cancelledCount: number;
	disputedCount: number;
	riderSearches: number;
	riderAssigned: number;
	riderWithin10: number;
	riderSecondsSum: number;
	activeShops: number;
	activeRiders: number;
};

const ZERO: Raw = {
	ordersPlaced: 0,
	gmvDeliveredPaisa: 0,
	keptCount: 0,
	droppedCount: 0,
	missedCount: 0,
	deliveredCount: 0,
	cancelledCount: 0,
	disputedCount: 0,
	riderSearches: 0,
	riderAssigned: 0,
	riderWithin10: 0,
	riderSecondsSum: 0,
	activeShops: 0,
	activeRiders: 0,
};

function withRates({ riderSecondsSum, ...raw }: Raw): KpiCounts {
	return {
		...raw,
		acceptanceRateBps: ratio(raw.keptCount, raw.keptCount + raw.droppedCount),
		completionRateBps: ratio(raw.deliveredCount, raw.ordersPlaced),
		disputeRateBps: ratio(raw.disputedCount, raw.deliveredCount),
		riderWithin10Bps: ratio(raw.riderWithin10, raw.riderSearches),
		avgMinutesToRider:
			raw.riderAssigned === 0
				? null
				: Math.round((riderSecondsSum / raw.riderAssigned / 60) * 10) / 10,
	};
}

@Injectable()
export class KpiService implements OnModuleInit {
	private readonly logger = new Logger('Kpi');

	constructor(
		private readonly prisma: PrismaService,
		private readonly timers: TimersService,
	) {}

	onModuleInit(): void {
		this.timers.handle(ROLLUP_TIMER, async () => {
			await this.rollupRecent();
			await this.scheduleNextRollup();
		});
		this.timers.registerReconciler('kpi', () => this.scheduleNextRollup());
	}

	async scheduleNextRollup(): Promise<number> {
		const at = new Date((Math.floor(Date.now() / HOUR_MS) + 1) * HOUR_MS);
		await this.timers.schedule(
			{ timer: ROLLUP_TIMER, entityId: 'all', version: Math.floor(at.getTime() / 1000) },
			at,
		);
		return 1;
	}

	/** The days the dashboard can show (orders change for days after they are placed). */
	async rollupRecent(now = new Date()): Promise<number> {
		return this.rollup(Array.from({ length: KPI_MAX_DAYS }, (_, i) => pkDayBefore(now, i)));
	}

	/** Rebuilds the given Pakistan days for every district. Returns how many days were rebuilt. */
	async rollup(days: string[]): Promise<number> {
		if (!days.length) return 0;
		await this.prisma.$transaction(
			async (tx) => {
				await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLLUP_LOCK})`;
				await tx.kpiDaily.deleteMany({ where: { day: { in: days.map(dateOf) } } });
				await tx.$executeRaw`
				WITH o AS (
				  SELECT o.id, o.district_id, o.shop_id, o.status, o.total_paisa, o.confirmed_at, o.delivered_at,
				         o.cancel_reason_code,
				         (o.placed_at AT TIME ZONE 'Asia/Karachi')::date AS day,
				         ${ORDER_OUTCOME_COLUMNS}
				  FROM orders o
				  WHERE (o.placed_at AT TIME ZONE 'Asia/Karachi')::date = ANY(${days}::date[])
				),
				d AS (
				  SELECT dl.order_id, dl.rider_id, dl.searching_since, dl.assigned_at,
				         extract(epoch FROM dl.assigned_at - dl.searching_since) AS secs
				  FROM deliveries dl JOIN o ON o.id = dl.order_id
				  WHERE dl.searching_since IS NOT NULL
				),
				t AS (SELECT DISTINCT tk.order_id FROM tickets tk JOIN o ON o.id = tk.order_id)
				INSERT INTO kpi_daily (district_id, day, orders_placed, gmv_delivered_paisa, kept_count,
				  dropped_count, missed_count, delivered_count, cancelled_count, disputed_count, rider_searches,
				  rider_assigned, rider_within_10, rider_seconds_sum, rider_median_seconds, active_shops,
				  active_riders, updated_at)
				SELECT o.district_id, o.day,
				  count(*),
				  coalesce(sum(o.total_paisa) FILTER (WHERE o.delivered_at IS NOT NULL), 0),
				  count(*) FILTER (WHERE ${KEPT}),
				  count(*) FILTER (WHERE o.dropped),
				  count(*) FILTER (WHERE o.cancel_reason_code = 'SHOP_TIMEOUT'),
				  count(*) FILTER (WHERE o.delivered_at IS NOT NULL),
				  count(*) FILTER (WHERE o.status IN ('CANCELLED', 'REJECTED')),
				  count(t.order_id),
				  count(d.order_id),
				  count(d.assigned_at),
				  count(*) FILTER (WHERE d.assigned_at IS NOT NULL AND d.secs <= 600),
				  coalesce(sum(d.secs) FILTER (WHERE d.assigned_at IS NOT NULL), 0)::bigint,
				  (percentile_cont(0.5) WITHIN GROUP (ORDER BY d.secs) FILTER (WHERE d.assigned_at IS NOT NULL))::int,
				  count(DISTINCT o.shop_id),
				  count(DISTINCT d.rider_id),
				  now()
				FROM o LEFT JOIN d ON d.order_id = o.id LEFT JOIN t ON t.order_id = o.id
				GROUP BY o.district_id, o.day`;
			},
			{ timeout: 60_000 },
		);
		return days.length;
	}

	async report(q: KpiFilter, now = new Date()): Promise<KpiResponse> {
		const districts = districtsOf(q);
		const to = pkDayBefore(now, 0);
		const from = pkDayBefore(now, q.days - 1);
		const rows = await this.prisma.kpiDaily.findMany({
			where: {
				day: { gte: dateOf(from), lte: dateOf(to) },
				...(districts ? { districtId: { in: districts } } : {}),
			},
		});
		const byDay = new Map<string, { raw: Raw; medians: (number | null)[] }>();
		const totals: Raw = { ...ZERO };
		for (const r of rows) {
			const day = r.day.toISOString().slice(0, 10);
			const entry = byDay.get(day) ?? { raw: { ...ZERO }, medians: [] };
			const raw: Raw = {
				ordersPlaced: r.ordersPlaced,
				gmvDeliveredPaisa: Number(r.gmvDeliveredPaisa),
				keptCount: r.keptCount,
				droppedCount: r.droppedCount,
				missedCount: r.missedCount,
				deliveredCount: r.deliveredCount,
				cancelledCount: r.cancelledCount,
				disputedCount: r.disputedCount,
				riderSearches: r.riderSearches,
				riderAssigned: r.riderAssigned,
				riderWithin10: r.riderWithin10,
				riderSecondsSum: Number(r.riderSecondsSum),
				activeShops: r.activeShops,
				activeRiders: r.activeRiders,
			};
			for (const k of Object.keys(raw) as (keyof Raw)[]) {
				entry.raw[k] += raw[k];
				totals[k] += raw[k];
			}
			entry.medians.push(r.riderMedianSeconds);
			byDay.set(day, entry);
		}
		const days: KpiDay[] = [];
		for (let i = 0; i < q.days; i++) {
			const day = pkDayBefore(now, i);
			const entry = byDay.get(day);
			// One district → its own median; several → the busiest district's is not meaningful, so
			// the median is shown only when exactly one district has rider data that day.
			const medians = (entry?.medians ?? []).filter((m): m is number => m !== null);
			days.push({
				day,
				...withRates(entry?.raw ?? ZERO),
				medianMinutesToRider:
					medians.length === 1 ? Math.round(((medians[0] as number) / 60) * 10) / 10 : null,
			});
		}
		const latest = rows.reduce<Date | null>(
			(max, r) => (!max || r.updatedAt > max ? r.updatedAt : max),
			null,
		);
		// Shops and riders active across the range are not the sum of daily counts: count them directly.
		const [active] = await this.prisma.$queryRaw<{ shops: bigint; riders: bigint }[]>`
			SELECT count(DISTINCT o.shop_id) AS shops, count(DISTINCT dl.rider_id) AS riders
			FROM orders o LEFT JOIN deliveries dl ON dl.order_id = o.id
			WHERE (o.placed_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN ${from}::date AND ${to}::date
			  ${districtSql(Prisma.sql`o.district_id`, districts)}`;
		totals.activeShops = Number(active?.shops ?? 0);
		totals.activeRiders = Number(active?.riders ?? 0);
		return {
			from,
			to,
			days,
			totals: withRates(totals),
			updatedAt: latest?.toISOString() ?? null,
		};
	}

	/** Per shop, live (not from the rollup): who is missing orders, with holiday and auto-accept. */
	async shops(q: KpiFilter, now = new Date()): Promise<KpiShopsResponse> {
		const districts = districtsOf(q);
		const to = pkDayBefore(now, 0);
		const from = pkDayBefore(now, q.days - 1);
		const rows = await this.prisma.$queryRaw<
			{
				id: string;
				name: string;
				status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
				is_open: boolean;
				auto_accept: boolean;
				holiday_from: Date | null;
				holiday_to: Date | null;
				holiday_note: string | null;
				placed: bigint;
				kept: bigint;
				dropped: bigint;
				missed: bigint;
				delivered_ever: bigint;
			}[]
		>`
			WITH o AS (
			  SELECT o.shop_id, o.status, o.confirmed_at, o.delivered_at, o.cancel_reason_code,
			         (o.placed_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN ${from}::date AND ${to}::date AS in_range,
			         ${ORDER_OUTCOME_COLUMNS}
			  FROM orders o
			  WHERE true ${districtSql(Prisma.sql`o.district_id`, districts)}
			),
			agg AS (
			  SELECT shop_id,
			         count(*) FILTER (WHERE in_range) AS placed,
			         count(*) FILTER (WHERE in_range AND ${KEPT}) AS kept,
			         count(*) FILTER (WHERE in_range AND dropped) AS dropped,
			         count(*) FILTER (WHERE in_range AND cancel_reason_code = 'SHOP_TIMEOUT') AS missed,
			         count(*) FILTER (WHERE delivered_at IS NOT NULL) AS delivered_ever
			  FROM o GROUP BY shop_id
			)
			SELECT s.id, s.name, s.status::text AS status, s.is_open, s.auto_accept, s.holiday_from, s.holiday_to,
			       s.holiday_note, coalesce(a.placed, 0) AS placed, coalesce(a.kept, 0) AS kept,
			       coalesce(a.dropped, 0) AS dropped, coalesce(a.missed, 0) AS missed,
			       coalesce(a.delivered_ever, 0) AS delivered_ever
			FROM shops s LEFT JOIN agg a ON a.shop_id = s.id
			WHERE (coalesce(a.placed, 0) > 0 OR s.auto_accept)
			  ${districtSql(Prisma.sql`s.district_id`, districts)}
			ORDER BY missed DESC, dropped DESC, placed DESC, s.name
			LIMIT 200`;
		return {
			from,
			to,
			items: rows.map((r) => {
				const kept = Number(r.kept);
				const dropped = Number(r.dropped);
				return {
					shopId: r.id,
					name: r.name,
					status: r.status,
					isOpen: r.is_open,
					holiday: shopHolidayView(
						{ holidayFrom: r.holiday_from, holidayTo: r.holiday_to, holidayNote: r.holiday_note },
						now,
					),
					autoAccept: r.auto_accept,
					ordersPlaced: Number(r.placed),
					keptCount: kept,
					droppedCount: dropped,
					missedCount: Number(r.missed),
					acceptanceRateBps: ratio(kept, kept + dropped),
					deliveredEver: Number(r.delivered_ever),
				};
			}),
		};
	}
}
