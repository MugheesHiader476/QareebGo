/**
 * The rider's side of a job (tasks 4.2, 4.5; docs/plan/08 §2, §5, §6):
 *
 *  - Going online (approved, not over the cash limit) and location batches. The latest point is
 *    kept on rider_profiles (PostGIS, used by dispatch); 1 in 3 points goes to location_pings
 *    (job GPS trail); during a job the buyer and shop get a live hint at most every 5 s.
 *  - Job steps: arrived at shop → pickup (shop's pickup code + parcel photo) → arrived at buyer →
 *    delivered (buyer's delivery code + photo + within 200 m of the pin + any cash the shop asked
 *    for) — or failed (buyer not available after 10 min and 2 calls, refused, accident) →
 *    return to shop (shop's return code).
 *  - Codes: CSPRNG, AES-GCM at rest, constant-time compare, 5 tries then locked, never logged.
 */
import { Injectable } from '@nestjs/common';
import {
	DROP_MAX_DISTANCE_M,
	haversineMeters,
	type LocationBody,
	MAX_PICKUP_CODE_TRIES,
	type RiderEarningsView,
	type RiderJobView,
	type RiderOfferView,
	type deliverBody,
	type riderFailBody,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { decrypt, safeEqual } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from '../events/outbox.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { moveDelivery, RIDER_BUSY } from './delivery-state.js';
import { DispatchService } from './dispatch.service.js';

/** Calls to the buyer before "buyer not available" (08 §1 timers). */
const MIN_BUYER_CALLS = 2;
const MAX_POINT_AGE_MS = 10 * 60_000;
const LIVE_HINT_SECONDS = 5;

const jobInclude = {
	order: {
		include: {
			shop: true,
			buyer: { select: { fullName: true, phoneE164: true } },
			items: { select: { nameSnapshot: true, quantity: true } },
		},
	},
	calls: { select: { calleeRole: true } },
} as const;

@Injectable()
export class JobsService {
	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly orders: OrdersService,
		private readonly dispatch: DispatchService,
		private readonly outbox: OutboxService,
		private readonly settings: SettingsService,
		private readonly redis: RedisService,
		private readonly realtime: RealtimeService,
		private readonly rateLimit: RateLimitService,
	) {}

	// ───────────────────────────── online / location ─────────────────────────────

	async setAvailability(user: AuthUser, online: boolean): Promise<void> {
		const rider = await this.dispatch.myRider(user);
		if (rider.availability === 'ON_JOB') {
			if (online) return;
			throw AppError.conflict('ON_JOB', 'Finish your current job before going offline.');
		}
		if (!online) {
			// Conditional: a job accepted at this very moment keeps the rider ON_JOB.
			const off = await this.prisma.riderProfile.updateMany({
				where: { id: rider.id, availability: { in: ['ONLINE', 'OFFLINE'] } },
				data: { availability: 'OFFLINE' },
			});
			if (off.count !== 1)
				throw AppError.conflict('ON_JOB', 'Finish your current job before going offline.');
			return;
		}
		if (rider.status !== 'ACTIVE')
			throw AppError.unprocessable('NOT_APPROVED', 'Your rider account is not active yet.');
		if (rider.cashInHandPaisa > rider.cashLimitPaisa)
			throw AppError.unprocessable(
				'CASH_LIMIT_EXCEEDED',
				'You are carrying more cash than your limit. Hand it over first.',
			);
		// Conditional: never turns ON_JOB back to ONLINE, nor a just-suspended rider online.
		await this.prisma.riderProfile.updateMany({
			where: { id: rider.id, status: 'ACTIVE', availability: { in: ['ONLINE', 'OFFLINE'] } },
			data: { availability: 'ONLINE' },
		});
	}

	/** Batched points from the app; only while online or on a job. */
	async ingest(user: AuthUser, body: LocationBody): Promise<{ accepted: number }> {
		// The app sends a batch every 10–30 s; 60 a minute is plenty and stops floods.
		await this.rateLimit.consume(`rider-loc:${user.id}`, 60, 60);
		const rider = await this.dispatch.myRider(user);
		if (rider.availability === 'OFFLINE' || rider.status !== 'ACTIVE')
			throw AppError.conflict('NOT_ONLINE', 'Go online to share your location.');
		const now = Date.now();
		const points = body.points
			.map((p) => ({ ...p, t: new Date(p.at).getTime() }))
			.filter((p) => p.t <= now + 60_000 && now - p.t <= MAX_POINT_AGE_MS)
			.sort((a, b) => a.t - b.t);
		const last = points.at(-1);
		if (!last) return { accepted: 0 };
		const job = await this.prisma.delivery.findFirst({
			where: { riderId: rider.id, status: { in: [...RIDER_BUSY] } },
			select: {
				id: true,
				status: true,
				order: { select: { buyerUserId: true, shopId: true, id: true } },
			},
		});
		// Never move the "last seen" time backwards (late batches from a slow network).
		const lastAt = new Date(Math.min(last.t, now));
		await this.prisma.riderProfile.updateMany({
			where: { id: rider.id, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: lastAt } }] },
			data: { lastLat: last.lat, lastLng: last.lng, lastSeenAt: lastAt },
		});
		const trail = points.filter((_, i) => i % 3 === 0 || i === points.length - 1);
		await this.prisma.locationPing.createMany({
			data: trail.map((p) => ({
				riderId: rider.id,
				deliveryId: job?.id ?? null,
				lat: p.lat,
				lng: p.lng,
				accuracyM: p.accuracyM ?? null,
				speedMps: p.speedMps ?? null,
				createdAt: new Date(Math.min(p.t, now)),
			})),
		});
		if (job) {
			// Live position: shop from assignment on, buyer only after pickup (08 §5) — max 1 per 5 s.
			const first = await this.redis.client.set(
				`rt:loc:${job.id}`,
				'1',
				'EX',
				LIVE_HINT_SECONDS,
				'NX',
			);
			if (first === 'OK') {
				const to = [rooms.shop(job.order.shopId)];
				if (job.status === 'PICKED_UP' || job.status === 'AT_DROP')
					to.push(rooms.user(job.order.buyerUserId));
				this.realtime.emit(to, 'rider.location', {
					orderId: job.order.id,
					lat: last.lat,
					lng: last.lng,
					at: lastAt.toISOString(),
				});
			}
		}
		return { accepted: points.length };
	}

	// ───────────────────────────── offers & jobs ─────────────────────────────

	async offers(user: AuthUser): Promise<{ items: RiderOfferView[] }> {
		const rider = await this.dispatch.myRider(user);
		const rows = await this.prisma.deliveryOffer.findMany({
			where: {
				riderId: rider.id,
				response: 'PENDING',
				expiresAt: { gt: new Date() },
				delivery: { status: 'SEARCHING' },
			},
			include: { delivery: { include: { order: { include: { shop: true } } } } },
			orderBy: { sentAt: 'desc' },
		});
		return {
			items: rows.map((o) => {
				const d = o.delivery;
				const area = (d.order.addressSnapshot as { areaName?: string | null }).areaName ?? null;
				return {
					deliveryId: d.id,
					orderNo: d.order.orderNo,
					pickup: {
						name: d.order.shop.name,
						areaName: d.order.shop.landmarkText,
						distanceM: o.distanceM,
					},
					drop: { areaName: area, distanceM: d.distanceM },
					vehicleClass: d.requiredVehicle,
					sizeClass: d.sizeClass,
					packagesCount: d.packagesCount,
					estWeightKg: d.estWeightKg === null ? null : Number(d.estWeightKg),
					isFragile: d.isFragile,
					riderFeePaisa: Number(d.riderFeePaisa),
					cashToCollectPaisa: Number(d.cashToCollectPaisa),
					expiresAt: o.expiresAt.toISOString(),
				};
			}),
		};
	}

	private async myJob(user: AuthUser, deliveryId: string) {
		const rider = await this.dispatch.myRider(user);
		const d = await this.prisma.delivery.findFirst({
			where: { id: deliveryId, riderId: rider.id },
			include: jobInclude,
		});
		if (!d) throw AppError.notFound('JOB_NOT_FOUND');
		return { rider, d };
	}

	async activeJob(user: AuthUser): Promise<{ job: RiderJobView | null }> {
		const rider = await this.dispatch.myRider(user);
		const d = await this.prisma.delivery.findFirst({
			where: { riderId: rider.id, status: { in: [...RIDER_BUSY] } },
			include: jobInclude,
		});
		return { job: d ? await this.jobView(d) : null };
	}

	async job(user: AuthUser, deliveryId: string): Promise<RiderJobView> {
		return this.jobView((await this.myJob(user, deliveryId)).d);
	}

	private async jobView(d: Awaited<ReturnType<JobsService['myJob']>>['d']): Promise<RiderJobView> {
		const cfg = await this.settings.get('order.timers');
		const address = d.order.addressSnapshot as {
			landmarkText?: string;
			areaName?: string | null;
			contactPhone?: string | null;
		};
		const active = RIDER_BUSY.includes(d.status);
		const buyerCalls = d.calls.filter((c) => c.calleeRole === 'BUYER').length;
		const canFailAfter = d.arrivedDropAt
			? new Date(d.arrivedDropAt.getTime() + cfg.waitAtDropMinutes * 60_000)
			: null;
		const actions: RiderJobView['actions'] = [];
		if (d.status === 'ASSIGNED') actions.push('arrived_pickup', 'pickup', 'drop');
		if (d.status === 'AT_PICKUP') actions.push('pickup', 'drop');
		if (d.status === 'PICKED_UP') actions.push('arrived_drop', 'deliver', 'fail');
		if (d.status === 'AT_DROP') actions.push('deliver', 'fail');
		if (d.status === 'RETURNING') actions.push('returned');
		return {
			deliveryId: d.id,
			orderId: d.orderId,
			orderNo: d.order.orderNo,
			status: d.status,
			shop: {
				name: d.order.shop.name,
				phone: active ? d.order.shop.phonePublic : null,
				landmarkText: d.order.shop.landmarkText,
				lat: d.pickupLat,
				lng: d.pickupLng,
			},
			buyer: {
				firstName: (d.order.buyer.fullName ?? '').split(' ')[0] || '—',
				phone: active ? (address.contactPhone ?? d.order.buyer.phoneE164) : null,
				addressText: [address.landmarkText, address.areaName].filter(Boolean).join(', '),
				lat: d.dropLat,
				lng: d.dropLng,
			},
			items: d.order.items.map((i) => ({ name: i.nameSnapshot, quantity: i.quantity })),
			vehicleClass: d.requiredVehicle,
			sizeClass: d.sizeClass,
			packagesCount: d.packagesCount,
			isFragile: d.isFragile,
			declaredValuePaisa: Number(d.declaredValuePaisa),
			riderFeePaisa: Number(d.riderFeePaisa),
			cashToCollectPaisa: Number(d.cashToCollectPaisa),
			distanceM: d.distanceM,
			assignedAt: d.assignedAt?.toISOString() ?? null,
			arrivedDropAt: d.arrivedDropAt?.toISOString() ?? null,
			buyerCallCount: buyerCalls,
			canFailAfter: canFailAfter?.toISOString() ?? null,
			actions,
		};
	}

	async history(user: AuthUser, q: { limit: number; cursor?: string }) {
		const rider = await this.dispatch.myRider(user);
		const rows = await this.prisma.delivery.findMany({
			where: {
				riderId: rider.id,
				status: { in: ['DELIVERED', 'RETURNED', 'CANCELLED', 'FAILED'] },
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: { order: { select: { orderNo: true, shop: { select: { name: true } } } } },
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((d) => ({
				deliveryId: d.id,
				orderNo: d.order.orderNo,
				status: d.status,
				shopName: d.order.shop.name,
				riderFeePaisa: Number(d.riderFeePaisa),
				cashCollectedPaisa: d.cashCollectedPaisa === null ? null : Number(d.cashCollectedPaisa),
				distanceM: d.distanceM,
				at: (d.deliveredAt ?? d.updatedAt).toISOString(),
			})),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	/** Fees earned on delivered jobs (paying them out is M5, decided with the owner — Q-09). */
	async earnings(user: AuthUser): Promise<RiderEarningsView> {
		const rider = await this.dispatch.myRider(user);
		// Pakistan days/weeks (UTC+5, no daylight saving).
		const pk = new Date(Date.now() + 5 * 3_600_000);
		const dayStart = new Date(
			Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate()) - 5 * 3_600_000,
		);
		const weekStart = new Date(dayStart.getTime() - ((pk.getUTCDay() + 6) % 7) * 86_400_000);
		const sum = async (from?: Date) => {
			const r = await this.prisma.delivery.aggregate({
				where: {
					riderId: rider.id,
					status: 'DELIVERED',
					...(from ? { deliveredAt: { gte: from } } : {}),
				},
				_count: { _all: true },
				_sum: { riderFeePaisa: true },
			});
			return { jobs: r._count._all, feesPaisa: Number(r._sum.riderFeePaisa ?? 0n) };
		};
		return {
			today: await sum(dayStart),
			week: await sum(weekStart),
			total: await sum(),
			cashInHandPaisa: Number(rider.cashInHandPaisa),
			cashLimitPaisa: Number(rider.cashLimitPaisa),
		};
	}

	// ───────────────────────────── job steps ─────────────────────────────

	private ref(d: Awaited<ReturnType<JobsService['myJob']>>['d']) {
		return {
			delivery: { id: d.id, status: d.status, orderId: d.orderId, riderId: d.riderId },
			order: {
				id: d.order.id,
				orderNo: d.order.orderNo,
				shopId: d.order.shopId,
				buyerUserId: d.order.buyerUserId,
			},
		};
	}

	async arrivedPickup(user: AuthUser, deliveryId: string): Promise<RiderJobView> {
		const { d } = await this.myJob(user, deliveryId);
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction((tx) =>
			moveDelivery(tx, this.outbox, delivery, order, 'AT_PICKUP', 'RIDER', {
				actorId: user.id,
				data: { arrivedPickupAt: new Date() },
			}),
		);
		return this.job(user, deliveryId);
	}

	/** Shop's pickup code + parcel photo → PICKED_UP, and the order goes OUT_FOR_DELIVERY. */
	async pickup(
		user: AuthUser,
		deliveryId: string,
		body: { code: string; photoFileId: string; lat: number; lng: number },
	): Promise<RiderJobView> {
		const { rider, d } = await this.myJob(user, deliveryId);
		if (d.status !== 'ASSIGNED' && d.status !== 'AT_PICKUP')
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job is not waiting for pickup.');
		if (d.order.status !== 'READY_FOR_PICKUP')
			throw AppError.conflict('NOT_PACKED', 'The shop has not marked the order as packed yet.');
		await this.checkCode(
			d.id,
			d.pickupCodeEnc,
			d.pickupCodeTries,
			body.code,
			'pickupCodeTries',
			'PICKUP',
		);
		const file = await this.proofFile(user, body.photoFileId);
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction(async (tx) => {
			let current = delivery;
			if (current.status === 'ASSIGNED') {
				await moveDelivery(tx, this.outbox, current, order, 'AT_PICKUP', 'RIDER', {
					actorId: user.id,
					data: { arrivedPickupAt: new Date() },
				});
				current = { ...current, status: 'AT_PICKUP' };
			}
			await moveDelivery(tx, this.outbox, current, order, 'PICKED_UP', 'RIDER', {
				actorId: user.id,
				data: { pickedUpAt: new Date() },
			});
			await tx.proofPhoto.create({
				data: { deliveryId: d.id, kind: 'PICKUP', fileId: file.id, lat: body.lat, lng: body.lng },
			});
			await this.orders.move(tx, d.order, 'OUT_FOR_DELIVERY', 'RIDER', rider.userId, {
				meta: { deliveryId: d.id },
			});
		});
		return this.job(user, deliveryId);
	}

	async arrivedDrop(user: AuthUser, deliveryId: string): Promise<RiderJobView> {
		const { d } = await this.myJob(user, deliveryId);
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction((tx) =>
			moveDelivery(tx, this.outbox, delivery, order, 'AT_DROP', 'RIDER', {
				actorId: user.id,
				data: { arrivedDropAt: new Date() },
			}),
		);
		return this.job(user, deliveryId);
	}

	/** Buyer's code + photo + at the pin (+ cash if the shop asked) → DELIVERED. */
	async deliver(
		user: AuthUser,
		deliveryId: string,
		body: z.output<typeof deliverBody>,
	): Promise<RiderJobView> {
		const { rider, d } = await this.myJob(user, deliveryId);
		if (d.status !== 'PICKED_UP' && d.status !== 'AT_DROP')
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job is not out for delivery.');
		const away = haversineMeters(
			{ lat: body.lat, lng: body.lng },
			{ lat: d.dropLat, lng: d.dropLng },
		);
		if (away > DROP_MAX_DISTANCE_M)
			throw AppError.unprocessable('TOO_FAR_FROM_DROP', 'Go to the buyer’s location to deliver.', {
				distanceM: Math.round(away),
			});
		const cash = Number(d.cashToCollectPaisa);
		if (body.cashCollectedPaisa !== cash)
			throw AppError.unprocessable(
				'CASH_MISMATCH',
				'Collect exactly the cash amount shown in the job.',
				{
					cashToCollectPaisa: cash,
				},
			);
		await this.orders.verifyDeliveryCode(d.order, body.code);
		const file = await this.proofFile(user, body.photoFileId);
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction(async (tx) => {
			let current = delivery;
			if (current.status === 'PICKED_UP') {
				await moveDelivery(tx, this.outbox, current, order, 'AT_DROP', 'RIDER', {
					actorId: user.id,
					data: { arrivedDropAt: new Date() },
				});
				current = { ...current, status: 'AT_DROP' };
			}
			await moveDelivery(tx, this.outbox, current, order, 'DELIVERED', 'RIDER', {
				actorId: user.id,
				data: { deliveredAt: new Date(), cashCollectedPaisa: BigInt(cash) },
			});
			await tx.proofPhoto.create({
				data: { deliveryId: d.id, kind: 'DELIVERY', fileId: file.id, lat: body.lat, lng: body.lng },
			});
			await tx.riderProfile.update({
				where: { id: rider.id },
				data: {
					availability: 'ONLINE',
					completedCount: { increment: 1 },
					cashInHandPaisa: { increment: BigInt(cash) },
					lastJobAt: new Date(),
				},
			});
			// Under D-067 the buyer usually pays the shop directly; "collected" only when the rider took cash.
			await this.orders.move(tx, d.order, 'DELIVERED', 'RIDER', rider.userId, {
				data: cash > 0 ? { paymentStatus: 'COLLECTED' } : {},
				meta: { deliveryId: d.id, cashCollectedPaisa: cash },
			});
			await this.orders.countSold(tx, d.orderId);
		});
		await this.orders.scheduleCompletion(d.orderId);
		return this.job(user, deliveryId);
	}

	/** Couldn't deliver → parcel goes back to the shop (return code from the shop). */
	async fail(
		user: AuthUser,
		deliveryId: string,
		body: z.output<typeof riderFailBody>,
	): Promise<RiderJobView> {
		const { rider, d } = await this.myJob(user, deliveryId);
		if (d.status !== 'PICKED_UP' && d.status !== 'AT_DROP')
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job is not out for delivery.');
		const buyerSide = ['BUYER_UNREACHABLE', 'BUYER_REFUSED', 'WRONG_ADDRESS'].includes(
			body.reasonCode,
		);
		if (body.reasonCode === 'BUYER_UNREACHABLE') {
			const cfg = await this.settings.get('order.timers');
			const calls = d.calls.filter((c) => c.calleeRole === 'BUYER').length;
			const waitedEnough =
				d.arrivedDropAt !== null &&
				Date.now() - d.arrivedDropAt.getTime() >= cfg.waitAtDropMinutes * 60_000;
			if (!waitedEnough || calls < MIN_BUYER_CALLS)
				throw AppError.unprocessable(
					'WAIT_FOR_BUYER',
					'Wait at the buyer’s place and call them at least twice first.',
					{
						callsNeeded: Math.max(0, MIN_BUYER_CALLS - calls),
						canFailAfter: d.arrivedDropAt
							? new Date(d.arrivedDropAt.getTime() + cfg.waitAtDropMinutes * 60_000).toISOString()
							: null,
					},
				);
		} else if (buyerSide && d.status !== 'AT_DROP') {
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'Tap “I have arrived” at the buyer first.');
		}
		const file = body.photoFileId ? await this.proofFile(user, body.photoFileId) : null;
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction(async (tx) => {
			await this.orders.raiseAlert(tx, 'DELIVERY_FAILED', d.order);
			await moveDelivery(tx, this.outbox, delivery, order, 'FAILED', 'RIDER', {
				actorId: user.id,
				reason: body.reasonCode,
				data: { failureReason: body.reasonCode },
				extra: { hasNote: Boolean(body.note) },
			});
			await moveDelivery(
				tx,
				this.outbox,
				{ ...delivery, status: 'FAILED' },
				order,
				'RETURNING',
				'SYSTEM',
				{
					reason: body.reasonCode,
				},
			);
			if (file)
				await tx.proofPhoto.create({
					data: {
						deliveryId: d.id,
						kind: buyerSide ? 'DELIVERY' : 'DAMAGE',
						fileId: file.id,
						lat: body.lat ?? null,
						lng: body.lng ?? null,
					},
				});
			await this.orders.move(tx, d.order, 'DELIVERY_FAILED', 'RIDER', rider.userId, {
				reason: body.reasonCode,
				meta: { deliveryId: d.id },
			});
		});
		return this.job(user, deliveryId);
	}

	/** Parcel back at the shop: the shop's return code closes the job. */
	async returned(
		user: AuthUser,
		deliveryId: string,
		body: { code: string; lat: number; lng: number },
	): Promise<RiderJobView> {
		const { rider, d } = await this.myJob(user, deliveryId);
		if (d.status !== 'RETURNING')
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job is not being returned.');
		await this.checkCode(
			d.id,
			d.returnCodeEnc,
			d.returnCodeTries,
			body.code,
			'returnCodeTries',
			'RETURN',
		);
		const { delivery, order } = this.ref(d);
		await this.prisma.$transaction(async (tx) => {
			await moveDelivery(tx, this.outbox, delivery, order, 'RETURNED', 'RIDER', {
				actorId: user.id,
				data: { returnedAt: new Date() },
			});
			await tx.riderProfile.update({
				where: { id: rider.id },
				data: { availability: 'ONLINE', lastJobAt: new Date() },
			});
			await this.orders.move(tx, d.order, 'RETURNED', 'RIDER', rider.userId, {
				meta: { deliveryId: d.id },
			});
		});
		return this.job(user, deliveryId);
	}

	/** "Call" button tapped — logged (the wait-at-drop rule needs 2 calls to the buyer). */
	async callLog(user: AuthUser, deliveryId: string, callee: 'BUYER' | 'SHOP'): Promise<void> {
		const { d } = await this.myJob(user, deliveryId);
		if (!RIDER_BUSY.includes(d.status))
			throw AppError.conflict('DELIVERY_NOT_ALLOWED', 'This job has ended.');
		await this.prisma.callLog.create({
			data: { deliveryId: d.id, callerRole: 'RIDER', calleeRole: callee },
		});
	}

	// ───────────────────────────── helpers ─────────────────────────────

	private async checkCode(
		deliveryId: string,
		enc: Uint8Array | null,
		tries: number,
		code: string,
		field: 'pickupCodeTries' | 'returnCodeTries',
		kind: 'PICKUP' | 'RETURN',
	): Promise<void> {
		// Reserve the try atomically before comparing (parallel guesses cannot exceed the limit).
		const reserved = await this.prisma.delivery.updateMany({
			where: { id: deliveryId, [field]: { lt: MAX_PICKUP_CODE_TRIES } },
			data: { [field]: { increment: 1 } },
		});
		if (reserved.count !== 1)
			throw AppError.tooManyRequests(
				0,
				'CODE_LOCKED',
				'Too many wrong codes. Please call QareebGo support.',
			);
		const expected = enc ? decrypt(this.env.DATA_ENCRYPTION_KEY, enc) : '';
		const ok =
			expected.length === 4 &&
			safeEqual(Buffer.from(expected), Buffer.from(code.padEnd(4, ' ').slice(0, 4)));
		if (ok) return;
		const row = await this.prisma.delivery.findUniqueOrThrow({
			where: { id: deliveryId },
			select: { pickupCodeTries: true, returnCodeTries: true },
		});
		throw AppError.unprocessable(
			'CODE_INVALID',
			kind === 'PICKUP'
				? 'Wrong pickup code. Ask the shop to check the app.'
				: 'Wrong return code. Ask the shop to check the app.',
			{ triesLeft: Math.max(0, MAX_PICKUP_CODE_TRIES - row[field]) },
		);
	}

	/** A proof photo uploaded by this rider with purpose PROOF. */
	private async proofFile(user: AuthUser, fileId: string) {
		const file = await this.prisma.file.findFirst({ where: { id: fileId, ownerUserId: user.id } });
		if (!file) throw AppError.notFound('FILE_NOT_FOUND');
		if (file.purpose !== 'PROOF')
			throw AppError.unprocessable(
				'FILE_WRONG_PURPOSE',
				'Upload this photo as a delivery proof photo.',
			);
		if (file.status === 'REJECTED')
			throw AppError.unprocessable(
				'FILE_REJECTED',
				file.rejectReason ?? 'This photo was rejected. Please take it again.',
			);
		return file;
	}

	/** Used by the drop endpoint (rider gives the job back). */
	drop(user: AuthUser, deliveryId: string, reasonCode: string) {
		return this.dispatch.drop(user, deliveryId, reasonCode);
	}
}
