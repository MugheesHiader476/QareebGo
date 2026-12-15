/**
 * Dispatch (task 4.3; docs/plan/08 §3): broadcast waves, first accept wins.
 *
 *  - The shop requests a rider → delivery SEARCHING → wave 0 runs at once (3 km, best 5 riders).
 *  - Each wave waits offerTtl (45 s) in a BullMQ timer, then widens (6 km, 10 km, whole district).
 *    A wave that finds nobody new is skipped straight away. After the last wave → NO_RIDER_FOUND;
 *    the shop may search again (optionally with a bonus), cancel, or deliver itself.
 *  - Accept is ONE conditional UPDATE (`WHERE status = 'SEARCHING'`): exactly one winner; the
 *    others get 409 OFFER_TAKEN and their offers become LOST.
 *  - Riders come from PostGIS (`rider_profiles.last_location`, GIST index) — recent position only.
 *  - A rider who drops an accepted job gets a strike; 3 in 7 days suspends them (D-069).
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	applyBps,
	type DeliveryStatus,
	type DispatchSettings,
	deliveryFee,
	maxVehicle,
	nextWave,
	pickWave,
	requiredVehicle,
	type RiderCandidate,
	shouldSuspendForStrikes,
	type StrikeReason,
	type VehicleClass,
	waveCount,
	waveRadiusKm,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { requestRiderBody } from '@qareebgo/shared';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { encrypt, randomDigits } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from '../events/outbox.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PricingService } from '../orders/pricing.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { findMyShop } from '../shops/shop-access.js';
import {
	type DeliveryRef,
	moveDelivery,
	type OrderRef,
	recordDeliveryEvent,
	RIDER_BUSY,
} from './delivery-state.js';

const WAVE_TIMER = 'dispatch.wave';
/** A rider's position older than this is ignored (phone off / no signal). */
const FRESH_LOCATION_SECONDS = 120;
/** Transactions where many riders race for the same row: wait for the lock instead of failing. */
const RACE_TX = { maxWait: 10_000, timeout: 20_000 } as const;

type DeliveryRow = DeliveryRef & {
	searchingSince: Date | null;
	currentWave: number;
	waveStartedAt: Date | null;
	requiredVehicle: VehicleClass;
	declaredValuePaisa: bigint;
	cashToCollectPaisa: bigint;
	riderFeePaisa: bigint;
	bumpPaisa: bigint;
	order: OrderRef & {
		status: string;
		districtId: string;
		totalPaisa: bigint;
		shop: { ownerUserId: string };
	};
};

const withOrder = {
	order: {
		select: {
			id: true,
			orderNo: true,
			shopId: true,
			buyerUserId: true,
			status: true,
			districtId: true,
			totalPaisa: true,
			shop: { select: { ownerUserId: true } },
		},
	},
} as const;

/** Timer version: one per (search round, wave) so re-scheduling is a no-op and old rounds die. */
const timerVersion = (since: Date, wave: number) => Math.floor(since.getTime() / 1000) * 10 + wave;

@Injectable()
export class DispatchService implements OnModuleInit {
	private readonly logger = new Logger('Dispatch');

	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly orders: OrdersService,
		private readonly pricing: PricingService,
		private readonly outbox: OutboxService,
		private readonly timers: TimersService,
		private readonly settings: SettingsService,
		private readonly rateLimit: RateLimitService,
	) {}

	onModuleInit(): void {
		this.timers.handle(WAVE_TIMER, (job) => this.onWaveTimer(job));
		this.timers.registerReconciler('dispatch', () => this.reconcile());
	}

	private async dispatchSettings(): Promise<DispatchSettings> {
		return (await this.settings.get('dispatch')) as DispatchSettings;
	}

	private async load(db: Db, deliveryId: string): Promise<DeliveryRow | null> {
		return db.delivery.findUnique({
			where: { id: deliveryId },
			include: withOrder,
		}) as Promise<DeliveryRow | null>;
	}

	// ───────────────────────────── shop ─────────────────────────────

	private async myShopOrder(user: AuthUser, orderId: string) {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('ORDER_NOT_FOUND');
		const order = await this.prisma.order.findFirst({
			where: { id: orderId, shopId: shop.id },
			include: { delivery: true },
		});
		if (!order) throw AppError.notFound('ORDER_NOT_FOUND');
		// A shop paused by staff may still get a rider for orders it already accepted (D-113).
		if (shop.status !== 'ACTIVE' && shop.status !== 'SUSPENDED')
			throw AppError.forbidden('SHOP_NOT_ACTIVE', 'Your shop is not active.');
		return { shop, order };
	}

	/** "Request rider": parcel details → delivery SEARCHING → first wave of offers. */
	async requestRider(
		user: AuthUser,
		orderId: string,
		body: z.output<typeof requestRiderBody>,
	): Promise<void> {
		const { shop, order } = await this.myShopOrder(user, orderId);
		if (order.status !== 'CONFIRMED' && order.status !== 'READY_FOR_PICKUP')
			throw AppError.conflict(
				'ORDER_NOT_ALLOWED',
				'A rider can be requested once the order is accepted.',
			);
		if (order.delivery && order.delivery.status !== 'CANCELLED')
			throw AppError.conflict('DELIVERY_EXISTS', 'A rider is already requested for this order.');
		if (body.cashToCollectPaisa > Number(order.totalPaisa))
			throw AppError.unprocessable(
				'CASH_TOO_HIGH',
				'The rider cannot collect more than the order total.',
			);

		const now = new Date();
		const parcelVehicle = requiredVehicle(
			[
				{
					sizeClass: body.sizeClass,
					quantity: 1,
					weightGrams: body.estWeightKg ? Math.round(body.estWeightKg * 1000) : null,
				},
			],
			body.vehicleClass,
		);
		const vehicle = maxVehicle(order.vehicleClass ?? 'BIKE', parcelVehicle);
		const rule = await this.pricing.feeRule(this.prisma, order.districtId, vehicle, now);
		// The buyer's fee stays as quoted. A bigger vehicle than the order needed is priced fresh —
		// the shop pays the difference (08 §4; settled in M5).
		const feePaisa =
			vehicle === (order.vehicleClass ?? 'BIKE')
				? Number(order.deliveryFeePaisa)
				: deliveryFee({
						pickup: { lat: shop.lat, lng: shop.lng },
						drop: { lat: order.deliveryLat, lng: order.deliveryLng },
						rule,
						at: now,
					}).feePaisa;
		const platformCut = applyBps(feePaisa, rule.platformCutBps);
		const riderFee = feePaisa - platformCut + body.bumpPaisa;
		const key = this.env.DATA_ENCRYPTION_KEY;
		const data = {
			status: 'SEARCHING' as const,
			requiredVehicle: vehicle,
			packagesCount: body.packagesCount,
			estWeightKg: body.estWeightKg ?? null,
			sizeClass: body.sizeClass,
			isFragile: body.isFragile,
			declaredValuePaisa: BigInt(body.declaredValuePaisa ?? Number(order.itemsSubtotalPaisa)),
			cashToCollectPaisa: BigInt(body.cashToCollectPaisa),
			pickupLat: shop.lat,
			pickupLng: shop.lng,
			dropLat: order.deliveryLat,
			dropLng: order.deliveryLng,
			distanceM: order.distanceM ?? 0,
			riderFeePaisa: BigInt(riderFee),
			platformDeliveryCutPaisa: BigInt(platformCut),
			bumpPaisa: BigInt(body.bumpPaisa),
			riderId: null,
			pickupCodeEnc: encrypt(key, randomDigits(4)),
			returnCodeEnc: encrypt(key, randomDigits(4)),
			pickupCodeTries: 0,
			returnCodeTries: 0,
			otpAttempts: 0,
			currentWave: 0,
			waveStartedAt: null,
			searchingSince: now,
			assignedAt: null,
			arrivedPickupAt: null,
			pickedUpAt: null,
			arrivedDropAt: null,
			deliveredAt: null,
			failureReason: null,
			cashCollectedPaisa: null,
		};
		let deliveryId: string;
		try {
			deliveryId = await this.prisma.$transaction(async (tx) => {
				// Re-check inside the transaction: the order may have been cancelled meanwhile.
				const stillOpen = await tx.order.updateMany({
					where: { id: order.id, status: { in: ['CONFIRMED', 'READY_FOR_PICKUP'] } },
					data: { fulfilment: 'PLATFORM_DELIVERY' },
				});
				if (stillOpen.count !== 1)
					throw AppError.conflict('ORDER_CHANGED', 'This order just changed. Please refresh.');
				// Re-requesting after giving up reuses the order's one delivery row (unique per order):
				// CANCELLED → SEARCHING through the state machine (D-116). Two taps at once: the
				// conditional update lets one through, the second gets 409.
				if (order.delivery) {
					const previous = order.delivery;
					try {
						await moveDelivery(
							tx,
							this.outbox,
							{
								id: previous.id,
								status: 'CANCELLED',
								orderId: order.id,
								riderId: previous.riderId,
							},
							order,
							'SEARCHING',
							'SHOP',
							{ data, actorId: user.id, reason: 'SHOP_ASKED_AGAIN' },
						);
					} catch (error) {
						if (error instanceof AppError && error.status === 409)
							throw AppError.conflict(
								'DELIVERY_EXISTS',
								'A rider is already requested for this order.',
							);
						throw error;
					}
					return previous.id;
				}
				const id = (await tx.delivery.create({ data: { ...data, orderId: order.id } })).id;
				await recordDeliveryEvent(tx, {
					deliveryId: id,
					orderId: order.id,
					from: null,
					to: 'SEARCHING',
					actor: 'SHOP',
					actorId: user.id,
					riderId: null,
					previousRiderId: null,
					reason: null,
				});
				await this.outbox.add(tx, {
					aggregateType: 'delivery',
					aggregateId: id,
					eventType: 'delivery.searching',
					payload: {
						deliveryId: id,
						orderId: order.id,
						orderNo: order.orderNo,
						shopId: order.shopId,
						buyerUserId: order.buyerUserId,
						status: 'SEARCHING',
						actor: 'SHOP',
					},
				});
				return id;
			});
		} catch (error) {
			// Two first requests at once: the unique order_id lets one through.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict('DELIVERY_EXISTS', 'A rider is already requested for this order.');
			throw error;
		}
		await this.runWave(deliveryId, 0, now);
	}

	/** After NO_RIDER_FOUND: search again, optionally adding a bonus for the rider. */
	async retry(user: AuthUser, orderId: string, bumpPaisa: number): Promise<void> {
		const { order } = await this.myShopOrder(user, orderId);
		const d = order.delivery ? await this.load(this.prisma, order.delivery.id) : null;
		if (!d || d.status !== 'NO_RIDER_FOUND')
			throw AppError.conflict(
				'DELIVERY_NOT_ALLOWED',
				'Search again is possible after no rider was found.',
			);
		await this.restartSearch(d, 'SHOP', bumpPaisa, { actorId: user.id });
	}

	/** The shop stops looking for a rider (then it may deliver itself or ask again later). */
	async cancelSearch(user: AuthUser, orderId: string): Promise<void> {
		const { order } = await this.myShopOrder(user, orderId);
		const d = order.delivery ? await this.load(this.prisma, order.delivery.id) : null;
		if (!d || (d.status !== 'SEARCHING' && d.status !== 'NO_RIDER_FOUND'))
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'A rider is already on the way.');
		await this.prisma.$transaction(async (tx) => {
			await moveDelivery(tx, this.outbox, d, d.order, 'CANCELLED', 'SHOP', {
				reason: 'SHOP_CANCELLED_SEARCH',
				actorId: user.id,
			});
			await this.closeOffers(tx, d.id, 'EXPIRED');
		});
	}

	/** Self-delivery from the order screen: ends a search that found nobody (or is still running). */
	async beforeSelfDelivery(tx: Db, orderId: string): Promise<void> {
		const d = await tx.delivery.findUnique({ where: { orderId }, include: withOrder });
		if (!d || d.status === 'CANCELLED') return;
		if (d.status !== 'SEARCHING' && d.status !== 'NO_RIDER_FOUND')
			throw AppError.conflict('RIDER_ASSIGNED', 'A rider is handling this order.');
		await moveDelivery(
			tx,
			this.outbox,
			d as DeliveryRow,
			(d as DeliveryRow).order,
			'CANCELLED',
			'SHOP',
			{
				reason: 'SHOP_DELIVERS_ITSELF',
			},
		);
		await this.closeOffers(tx, d.id, 'EXPIRED');
	}

	// ───────────────────────────── waves ─────────────────────────────

	/** Riders near the pickup that could take this job (filters are re-checked in pickWave). */
	private async candidates(
		db: Db,
		d: DeliveryRow,
		radiusKm: number | null,
	): Promise<RiderCandidate[]> {
		const radiusM = radiusKm === null ? null : radiusKm * 1000;
		const rows = await db.$queryRaw<
			{
				id: string;
				user_id: string;
				status: string;
				availability: string;
				vehicle_class: VehicleClass;
				max_parcel_value_paisa: bigint;
				cash_limit_paisa: bigint;
				cash_in_hand_paisa: bigint;
				rating_avg: string;
				rating_count: number;
				last_job_at: Date | null;
				distance_m: number;
				active_jobs: number;
				already_asked: boolean;
			}[]
		>`
			SELECT rp.id, rp.user_id, rp.status::text, rp.availability::text, rp.vehicle_class,
			       rp.max_parcel_value_paisa, rp.cash_limit_paisa, rp.cash_in_hand_paisa,
			       rp.rating_avg::text, rp.rating_count, rp.last_job_at,
			       ST_Distance(rp.last_location, d.pickup_location)::int AS distance_m,
			       (SELECT count(*) FROM deliveries x
			         WHERE x.rider_id = rp.id AND x.status::text = ANY(${[...RIDER_BUSY]}::text[]))::int AS active_jobs,
			       EXISTS (SELECT 1 FROM delivery_offers o
			         WHERE o.delivery_id = d.id AND o.rider_id = rp.id AND o.sent_at >= d.searching_since) AS already_asked
			FROM deliveries d
			JOIN rider_profiles rp ON rp.district_id = ${d.order.districtId}::uuid
			WHERE d.id = ${d.id}::uuid
			  AND rp.status = 'ACTIVE' AND rp.availability = 'ONLINE'
			  AND rp.last_location IS NOT NULL
			  AND rp.last_seen_at > now() - make_interval(secs => ${FRESH_LOCATION_SECONDS})
			  AND (${radiusM}::float8 IS NULL OR ST_DWithin(rp.last_location, d.pickup_location, ${radiusM}::float8))
			ORDER BY distance_m
			LIMIT 200`;
		return rows.map((r) => ({
			riderId: r.id,
			userId: r.user_id,
			status: r.status,
			availability: r.availability,
			vehicleClass: r.vehicle_class,
			maxParcelValuePaisa: Number(r.max_parcel_value_paisa),
			cashLimitPaisa: Number(r.cash_limit_paisa),
			cashInHandPaisa: Number(r.cash_in_hand_paisa),
			activeJobs: r.active_jobs,
			distanceM: r.distance_m,
			ratingAvg: Number(r.rating_avg),
			ratingCount: r.rating_count,
			lastJobAt: r.last_job_at,
			alreadyAsked: r.already_asked,
		}));
	}

	/**
	 * Runs wave `wave` of the search that started at `since`, and the following waves at once
	 * if a wave finds nobody new. Stale calls (another round, already assigned) do nothing.
	 */
	async runWave(deliveryId: string, wave: number, since: Date): Promise<void> {
		const s = await this.dispatchSettings();
		for (let w = wave; w < waveCount(s); w++) {
			const now = new Date();
			const result = await this.prisma.$transaction(async (tx) => {
				await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${deliveryId}::uuid FOR UPDATE`;
				const d = await this.load(tx, deliveryId);
				if (!d || d.status !== 'SEARCHING' || d.searchingSince?.getTime() !== since.getTime())
					return null;
				const due = w === 0 ? d.waveStartedAt === null : d.currentWave === w - 1;
				if (!due) return null;
				const picked = pickWave(
					{
						requiredVehicle: d.requiredVehicle,
						declaredValuePaisa: Number(d.declaredValuePaisa),
						cashToCollectPaisa: Number(d.cashToCollectPaisa),
						shopOwnerUserId: d.order.shop.ownerUserId,
						buyerUserId: d.order.buyerUserId,
					},
					await this.candidates(tx, d, waveRadiusKm(s, w)),
					s,
					w,
					now,
				);
				const expiresAt = new Date(now.getTime() + s.offerTtlSeconds * 1000);
				for (const r of picked) {
					// Re-asking after a new search round reuses the (delivery, rider) offer row.
					await tx.$executeRaw`
						INSERT INTO delivery_offers (id, delivery_id, rider_id, wave, distance_m, sent_at, expires_at, response)
						VALUES (gen_random_uuid(), ${d.id}::uuid, ${r.riderId}::uuid, ${w}, ${r.distanceM}, ${now}, ${expiresAt}, 'PENDING')
						ON CONFLICT (delivery_id, rider_id) DO UPDATE
						SET wave = EXCLUDED.wave, distance_m = EXCLUDED.distance_m, sent_at = EXCLUDED.sent_at,
						    expires_at = EXCLUDED.expires_at, response = 'PENDING', responded_at = NULL`;
				}
				await tx.delivery.update({
					where: { id: d.id },
					data: { currentWave: w, waveStartedAt: now },
				});
				if (picked.length)
					await this.outbox.add(tx, {
						aggregateType: 'delivery',
						aggregateId: d.id,
						eventType: 'delivery.offers',
						payload: {
							deliveryId: d.id,
							orderNo: d.order.orderNo,
							riderUserIds: picked.map((r) => r.userId),
							riderFeePaisa: Number(d.riderFeePaisa),
							wave: w,
						},
					});
				const pending = await tx.deliveryOffer.aggregate({
					where: { deliveryId: d.id, response: 'PENDING', expiresAt: { gt: now } },
					_max: { expiresAt: true },
				});
				return { picked: picked.length, openUntil: pending._max.expiresAt };
			});
			if (!result) return;
			if (result.picked > 0) {
				// Wait for answers; the timer starts the next wave (or gives up after the last one).
				await this.timers.schedule(
					{
						timer: WAVE_TIMER,
						entityId: deliveryId,
						version: timerVersion(since, w + 1),
						data: { wave: w + 1, since: since.toISOString() },
					},
					new Date(now.getTime() + s.offerTtlSeconds * 1000),
				);
				return;
			}
			if (nextWave(s, w).action === 'give_up') {
				if (result.openUntil && result.openUntil > now) {
					// Nobody new to ask, but earlier offers are still open: wait for them.
					await this.timers.schedule(
						{
							timer: WAVE_TIMER,
							entityId: deliveryId,
							version: timerVersion(since, w + 1),
							data: { wave: w + 1, since: since.toISOString() },
						},
						result.openUntil,
					);
					return;
				}
				await this.giveUp(deliveryId, since);
				return;
			}
		}
	}

	async onWaveTimer(job: TimerJob): Promise<void> {
		const wave = Number(job.data?.wave);
		const since = new Date(String(job.data?.since));
		if (!Number.isInteger(wave) || Number.isNaN(since.getTime())) return;
		const s = await this.dispatchSettings();
		if (wave >= waveCount(s)) return this.giveUp(job.entityId, since);
		return this.runWave(job.entityId, wave, since);
	}

	private async giveUp(deliveryId: string, since: Date): Promise<void> {
		await this.prisma.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${deliveryId}::uuid FOR UPDATE`;
			const d = await this.load(tx, deliveryId);
			if (!d || d.status !== 'SEARCHING' || d.searchingSince?.getTime() !== since.getTime()) return;
			// Plan 12 §2: staff are alerted when a job finds no rider for the second time (D-117).
			const before = await tx.deliveryEvent.count({
				where: { deliveryId: d.id, toStatus: 'NO_RIDER_FOUND' },
			});
			await moveDelivery(tx, this.outbox, d, d.order, 'NO_RIDER_FOUND', 'SYSTEM');
			await this.closeOffers(tx, d.id, 'EXPIRED');
			if (before >= 1) await this.orders.raiseAlert(tx, 'NO_RIDER_FOUND_AGAIN', d.order);
		});
	}

	/** Re-creates lost wave timers from the database (worker start + every 5 minutes). */
	async reconcile(): Promise<number> {
		const s = await this.dispatchSettings();
		const searching = await this.prisma.delivery.findMany({
			where: { status: 'SEARCHING', searchingSince: { not: null } },
			select: { id: true, searchingSince: true, currentWave: true, waveStartedAt: true },
		});
		for (const d of searching) {
			const since = d.searchingSince as Date;
			const next = d.waveStartedAt === null ? 0 : d.currentWave + 1;
			const at = d.waveStartedAt
				? new Date(d.waveStartedAt.getTime() + s.offerTtlSeconds * 1000)
				: new Date();
			await this.timers.schedule(
				{
					timer: WAVE_TIMER,
					entityId: d.id,
					version: timerVersion(since, next),
					data: { wave: next, since: since.toISOString() },
				},
				at,
			);
		}
		return searching.length;
	}

	private async closeOffers(tx: Db, deliveryId: string, response: 'EXPIRED' | 'LOST') {
		await tx.deliveryOffer.updateMany({
			where: { deliveryId, response: 'PENDING' },
			data: { response, respondedAt: new Date() },
		});
	}

	private async restartSearch(
		d: DeliveryRow,
		actor: 'SHOP' | 'ADMIN' | 'RIDER' | 'SYSTEM',
		bumpPaisa = 0,
		opts: { strike?: StrikeReason; reason?: string; actorId?: string } = {},
	) {
		const since = new Date();
		await this.prisma.$transaction(async (tx) => {
			await moveDelivery(tx, this.outbox, d, d.order, 'SEARCHING', actor, {
				reason: opts.reason ?? null,
				actorId: opts.actorId ?? null,
				data: {
					riderId: null,
					assignedAt: null,
					arrivedPickupAt: null,
					searchingSince: since,
					currentWave: 0,
					waveStartedAt: null,
					bumpPaisa: { increment: BigInt(bumpPaisa) },
					riderFeePaisa: { increment: BigInt(bumpPaisa) },
				},
			});
			if (d.riderId) await this.freeRider(tx, d.riderId);
			if (d.riderId && opts.strike) await this.strike(tx, d.riderId, opts.strike, d.id);
		});
		await this.runWave(d.id, 0, since);
	}

	private async freeRider(tx: Db, riderId: string) {
		await tx.riderProfile.updateMany({
			where: { id: riderId, availability: 'ON_JOB' },
			data: { availability: 'ONLINE' },
		});
	}

	/** Records a strike; the 3rd in 7 days suspends the rider (they can't go online). */
	async strike(tx: Db, riderId: string, reason: StrikeReason, deliveryId: string | null) {
		await tx.riderStrike.create({ data: { riderId, reason, deliveryId } });
		const rider = await tx.riderProfile.update({
			where: { id: riderId },
			data: { strikeCount: { increment: 1 } },
		});
		const recent = await tx.riderStrike.findMany({
			where: { riderId, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
			select: { createdAt: true },
		});
		if (
			rider.status === 'ACTIVE' &&
			shouldSuspendForStrikes(
				recent.map((r) => r.createdAt),
				new Date(),
			)
		) {
			await tx.riderProfile.update({
				where: { id: riderId },
				data: { status: 'SUSPENDED', availability: 'OFFLINE', suspensionSource: 'STRIKES' },
			});
			await this.outbox.add(tx, {
				aggregateType: 'rider',
				aggregateId: riderId,
				eventType: 'rider.suspended',
				payload: { riderId, userId: rider.userId, reason: 'STRIKES' },
			});
		}
	}

	// ───────────────────────────── rider: accept / decline / drop ─────────────────────────────

	async myRider(user: AuthUser) {
		const rider = await this.prisma.riderProfile.findUnique({ where: { userId: user.id } });
		if (!rider) throw AppError.notFound('RIDER_NOT_FOUND', 'You are not a rider yet.');
		return rider;
	}

	/** First accept wins (exactly one, under any number of parallel taps). */
	async accept(user: AuthUser, deliveryId: string): Promise<void> {
		// Stricter on accept-offer (13 §2): stops scripted "accept everything" bots.
		await this.rateLimit.consume(`accept:${user.id}`, 30, 60);
		const rider = await this.myRider(user);
		if (rider.status !== 'ACTIVE')
			throw AppError.forbidden('RIDER_NOT_ACTIVE', 'Your rider account is not active.');
		const s = await this.dispatchSettings();
		await this.prisma.$transaction(async (tx) => {
			const d = await this.load(tx, deliveryId);
			const offer = d
				? await tx.deliveryOffer.findUnique({
						where: { deliveryId_riderId: { deliveryId, riderId: rider.id } },
					})
				: null;
			if (!d || !offer) throw AppError.notFound('OFFER_NOT_FOUND');
			// Same rider tapping twice (or retrying after a lost response): already theirs → fine.
			if (d.riderId === rider.id && RIDER_BUSY.includes(d.status)) return;
			if (
				offer.response !== 'PENDING' ||
				offer.expiresAt.getTime() < Date.now() ||
				d.status !== 'SEARCHING'
			)
				throw AppError.conflict('OFFER_TAKEN', 'Another rider took this job, or it has ended.');
			if (d.order.status !== 'CONFIRMED' && d.order.status !== 'READY_FOR_PICKUP')
				throw AppError.conflict('OFFER_TAKEN', 'This order was cancelled.');
			const cash = Number(d.cashToCollectPaisa);
			if (cash > 0 && Number(rider.cashInHandPaisa) + cash > Number(rider.cashLimitPaisa))
				throw AppError.unprocessable(
					'CASH_LIMIT_EXCEEDED',
					'You are carrying too much cash for this job.',
				);
			const busy = await tx.delivery.count({
				where: { riderId: rider.id, status: { in: [...RIDER_BUSY] } },
			});
			if (busy >= s.maxConcurrentJobs)
				throw AppError.conflict('RIDER_BUSY', 'Finish your current job first.');

			const lost = await tx.deliveryOffer.findMany({
				where: { deliveryId, response: 'PENDING', riderId: { not: rider.id } },
				select: { rider: { select: { userId: true } } },
			});
			// The race is decided here, through the state machine (audit API-005): moveDelivery's
			// conditional update lets only one rider see status SEARCHING.
			try {
				await moveDelivery(tx, this.outbox, d, d.order, 'ASSIGNED', 'RIDER', {
					data: { riderId: rider.id, assignedAt: new Date() },
					actorId: user.id,
					extra: { riderUserId: rider.userId, lostRiderUserIds: lost.map((o) => o.rider.userId) },
				});
			} catch (error) {
				if (error instanceof AppError && error.status === 409)
					throw AppError.conflict('OFFER_TAKEN', 'Another rider took this job.');
				throw error;
			}
			const onJob = await tx.riderProfile.updateMany({
				where: { id: rider.id, availability: 'ONLINE', status: 'ACTIVE' },
				data: { availability: 'ON_JOB', lastJobAt: new Date() },
			});
			if (onJob.count !== 1) throw AppError.conflict('NOT_ONLINE', 'Go online to take jobs.');
			await tx.deliveryOffer.update({
				where: { id: offer.id },
				data: { response: 'ACCEPTED', respondedAt: new Date() },
			});
			await this.closeOffers(tx, deliveryId, 'LOST');
		}, RACE_TX);
		// The wave timer still fires later and sees ASSIGNED → does nothing.
	}

	/** Ignoring is free (08 §3): the offer closes; when nobody is left to answer, the next wave starts. */
	async decline(user: AuthUser, deliveryId: string): Promise<void> {
		const rider = await this.myRider(user);
		const offer = await this.prisma.deliveryOffer.findUnique({
			where: { deliveryId_riderId: { deliveryId, riderId: rider.id } },
			include: { delivery: { select: { status: true, searchingSince: true, currentWave: true } } },
		});
		if (!offer) throw AppError.notFound('OFFER_NOT_FOUND');
		if (offer.response !== 'PENDING') return;
		const declined = await this.prisma.$transaction(async (tx) => {
			// Only an offer that is still open (an accept or "taken" at the same moment wins).
			const moved = await tx.deliveryOffer.updateMany({
				where: { id: offer.id, response: 'PENDING' },
				data: { response: 'DECLINED', respondedAt: new Date() },
			});
			if (moved.count !== 1) return false;
			await tx.riderProfile.update({
				where: { id: rider.id },
				data: { declineCount: { increment: 1 } },
			});
			return true;
		});
		if (!declined) return;
		const open = await this.prisma.deliveryOffer.count({
			where: { deliveryId, response: 'PENDING', expiresAt: { gt: new Date() } },
		});
		const d = offer.delivery;
		if (!open && d.status === 'SEARCHING' && d.searchingSince) {
			const s = await this.dispatchSettings();
			const nx = nextWave(s, d.currentWave);
			if (nx.action === 'wave') await this.runWave(deliveryId, nx.wave, d.searchingSince);
			else await this.giveUp(deliveryId, d.searchingSince);
		}
	}

	/** Rider gives back an accepted job before pickup: penalty strike, search starts again. */
	async drop(user: AuthUser, deliveryId: string, reasonCode: string): Promise<void> {
		const rider = await this.myRider(user);
		const d = await this.load(this.prisma, deliveryId);
		if (!d || d.riderId !== rider.id) throw AppError.notFound('JOB_NOT_FOUND');
		if (d.status !== 'ASSIGNED' && d.status !== 'AT_PICKUP')
			throw AppError.conflict(
				'DELIVERY_NOT_ALLOWED',
				'After pickup the job cannot be dropped. Use "Problem".',
			);
		await this.restartSearch(d, 'RIDER', 0, {
			strike: 'DROPPED_AFTER_ACCEPT',
			reason: reasonCode,
			actorId: user.id,
		});
	}

	/**
	 * A rider was suspended or banned (staff, strikes or the whole account — D-113): their open offers
	 * close and any job not yet picked up goes back to dispatch. A parcel already in their hands stays
	 * on the job and its order gets a staff alert (shown on the orders board as needing action).
	 * Safe to run twice.
	 */
	async releaseStoppedRider(riderId: string): Promise<{ released: number; alerted: number }> {
		await this.prisma.deliveryOffer.updateMany({
			where: { riderId, response: 'PENDING' },
			data: { response: 'EXPIRED', respondedAt: new Date() },
		});
		const held = await this.prisma.delivery.findMany({
			where: { riderId, status: { in: ['ASSIGNED', 'AT_PICKUP'] } },
			select: { id: true },
		});
		let released = 0;
		for (const { id } of held) {
			const d = await this.load(this.prisma, id);
			if (!d || d.riderId !== riderId || (d.status !== 'ASSIGNED' && d.status !== 'AT_PICKUP'))
				continue;
			try {
				await this.restartSearch(d, 'SYSTEM', 0, { reason: 'RIDER_SUSPENDED' });
				released += 1;
			} catch (error) {
				// Changed meanwhile (picked up, cancelled): nothing to release.
				if (!(error instanceof AppError && error.status === 409)) throw error;
			}
		}
		const carrying = await this.prisma.delivery.findMany({
			where: { riderId, status: { in: ['PICKED_UP', 'AT_DROP', 'FAILED', 'RETURNING'] } },
			select: { order: { select: { id: true, districtId: true } } },
		});
		for (const { order } of carrying)
			await this.orders.raiseAlert(this.prisma, 'RIDER_STOPPED_WITH_PARCEL', order);
		return { released, alerted: carrying.length };
	}

	// ───────────────────────────── order ended ─────────────────────────────

	/** Order cancelled / rejected: stop the search or release the rider (worker, on the order event). */
	async cancelForOrder(orderId: string, reason: string | null): Promise<void> {
		await this.prisma.$transaction(async (tx) => {
			const d = (await tx.delivery.findUnique({
				where: { orderId },
				include: withOrder,
			})) as DeliveryRow | null;
			const live: DeliveryStatus[] = ['SEARCHING', 'NO_RIDER_FOUND', 'ASSIGNED', 'AT_PICKUP'];
			if (!d || !live.includes(d.status)) return;
			await moveDelivery(tx, this.outbox, d, d.order, 'CANCELLED', 'SYSTEM', {
				reason: reason ?? 'ORDER_CANCELLED',
			});
			await this.closeOffers(tx, d.id, 'EXPIRED');
			if (d.riderId) await this.freeRider(tx, d.riderId);
		});
	}

	// ───────────────────────────── staff ─────────────────────────────

	private async adminDelivery(admin: AuthAdmin, deliveryId: string): Promise<DeliveryRow> {
		const d = await this.load(this.prisma, deliveryId);
		if (!d || (admin.districtIds.length && !admin.districtIds.includes(d.order.districtId)))
			throw AppError.notFound('DELIVERY_NOT_FOUND');
		return d;
	}

	/** Manual assign (OPS): any active, online, free rider whose vehicle fits. */
	async adminAssign(admin: AuthAdmin, deliveryId: string, riderId: string, reason: string) {
		let d = await this.adminDelivery(admin, deliveryId);
		const rider = await this.prisma.riderProfile.findFirst({
			where: { id: riderId, districtId: d.order.districtId },
		});
		if (!rider) throw AppError.notFound('RIDER_NOT_FOUND');
		if (rider.status !== 'ACTIVE' || rider.availability !== 'ONLINE')
			throw AppError.conflict('RIDER_NOT_AVAILABLE', 'This rider is not online and free.');
		if (rider.userId === d.order.shop.ownerUserId)
			throw AppError.conflict('OWN_SHOP', "A rider cannot deliver their own shop's order.");
		if (rider.userId === d.order.buyerUserId)
			throw AppError.conflict('OWN_ORDER', 'A rider cannot deliver their own order.');
		if (maxVehicle(rider.vehicleClass, d.requiredVehicle) !== rider.vehicleClass)
			throw AppError.conflict(
				'VEHICLE_TOO_SMALL',
				'This rider’s vehicle is too small for the parcel.',
			);
		await this.prisma.$transaction(async (tx) => {
			if (d.status === 'NO_RIDER_FOUND') {
				await moveDelivery(tx, this.outbox, d, d.order, 'SEARCHING', 'ADMIN', {
					reason,
					actorId: admin.id,
					data: { searchingSince: new Date() },
				});
				d = { ...d, status: 'SEARCHING' };
			}
			if (d.status !== 'SEARCHING')
				throw AppError.conflict(
					'DELIVERY_NOT_ALLOWED',
					'Unassign the current rider first (redispatch).',
				);
			const busy = await tx.delivery.count({
				where: { riderId: rider.id, status: { in: [...RIDER_BUSY] } },
			});
			if (busy) throw AppError.conflict('RIDER_BUSY', 'This rider already has a job.');
			await moveDelivery(tx, this.outbox, d, d.order, 'ASSIGNED', 'ADMIN', {
				reason,
				actorId: admin.id,
				data: { riderId: rider.id, assignedAt: new Date() },
				extra: { riderUserId: rider.userId, adminId: admin.id },
			});
			const taken = await tx.riderProfile.updateMany({
				where: { id: rider.id, availability: 'ONLINE' },
				data: { availability: 'ON_JOB', lastJobAt: new Date() },
			});
			if (taken.count !== 1)
				throw AppError.conflict('RIDER_NOT_AVAILABLE', 'This rider just went offline.');
			await tx.$executeRaw`
				INSERT INTO delivery_offers (id, delivery_id, rider_id, wave, distance_m, sent_at, expires_at, response, responded_at)
				VALUES (gen_random_uuid(), ${d.id}::uuid, ${rider.id}::uuid, ${d.currentWave}, 0, now(), now(), 'ACCEPTED', now())
				ON CONFLICT (delivery_id, rider_id) DO UPDATE SET response = 'ACCEPTED', responded_at = now()`;
			const lost = await tx.deliveryOffer.findMany({
				where: { deliveryId: d.id, response: 'PENDING' },
				select: { rider: { select: { userId: true } } },
			});
			await this.closeOffers(tx, d.id, 'LOST');
			await this.outbox.add(tx, {
				aggregateType: 'delivery',
				aggregateId: d.id,
				eventType: 'delivery.offers_revoked',
				payload: {
					deliveryId: d.id,
					riderUserIds: lost.map((o) => o.rider.userId),
					reason: 'TAKEN',
				},
			});
		});
	}

	/** Unassign the rider (no strike) or search again after "no rider found". */
	async adminRedispatch(admin: AuthAdmin, deliveryId: string, reason: string, bumpPaisa: number) {
		const d = await this.adminDelivery(admin, deliveryId);
		const allowed: DeliveryStatus[] = ['ASSIGNED', 'AT_PICKUP', 'NO_RIDER_FOUND'];
		if (!allowed.includes(d.status))
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job cannot be dispatched again now.');
		await this.restartSearch(d, 'ADMIN', bumpPaisa, { reason, actorId: admin.id });
	}

	async adminStrike(admin: AuthAdmin, riderId: string, note?: string) {
		const rider = await this.prisma.riderProfile.findFirst({
			where: {
				id: riderId,
				...(admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {}),
			},
		});
		if (!rider) throw AppError.notFound('RIDER_NOT_FOUND');
		await this.prisma.$transaction((tx) => this.strike(tx, rider.id, 'ADMIN', null));
		this.logger.log({ riderId, hasNote: Boolean(note) }, 'Admin strike');
	}
}
