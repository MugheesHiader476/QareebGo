/**
 * Staff: riders list / detail / live map, suspend & tier (task 4.8; docs/plan/11 Riders) and the
 * delivery fee rules with a preview calculator (task 4.4; 11 Pricing). District-limited staff only
 * see their districts; anything else is 404.
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminRiderDetail,
	DEFAULT_DELIVERY_FEE_RULES,
	DEFAULT_TIER_LIMITS,
	deliveryFee,
	type FeeRuleView,
	maskPhone,
	type adminRiderUpdateBody,
	type feePreviewBody,
	type saveFeeRuleBody,
	type TierLimits,
	VehicleClass,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthAdmin } from '../auth/auth-context.js';
import { districtWhere, staffDistricts } from '../auth/staff-districts.js';
import { AppError } from '../common/app-error.js';
import { OutboxService } from '../events/outbox.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { RIDER_BUSY } from './delivery-state.js';

const ONLINE_FRESH_MS = 10 * 60_000;

@Injectable()
export class AdminRidersService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly settings: SettingsService,
		private readonly outbox: OutboxService,
	) {}

	private scope(admin: AuthAdmin): Prisma.RiderProfileWhereInput {
		return admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {};
	}

	private loc(r: { lastLat: number | null; lastLng: number | null; lastSeenAt: Date | null }) {
		return r.lastLat !== null && r.lastLng !== null && r.lastSeenAt
			? { lat: r.lastLat, lng: r.lastLng, at: r.lastSeenAt.toISOString() }
			: null;
	}

	async list(
		admin: AuthAdmin,
		q: {
			status?: string;
			availability?: string;
			districtId?: string;
			limit: number;
			cursor?: string;
		},
	) {
		const rows = await this.prisma.riderProfile.findMany({
			where: {
				...districtWhere(staffDistricts(admin, q.districtId)),
				...(q.status ? { status: q.status as never } : {}),
				...(q.availability ? { availability: q.availability as never } : {}),
				...(q.cursor ? { id: { lt: q.cursor } } : {}),
			},
			include: {
				user: { select: { fullName: true, phoneE164: true } },
				district: { select: { nameEn: true } },
			},
			orderBy: { id: 'desc' },
			take: q.limit + 1,
		});
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((r) => ({
				id: r.id,
				name: r.user.fullName,
				phoneMasked: maskPhone(r.user.phoneE164),
				districtName: r.district.nameEn,
				vehicleClass: r.vehicleClass,
				vehicleNumber: r.vehicleNumber,
				status: r.status,
				availability: r.availability,
				trustTier: r.trustTier,
				completedCount: r.completedCount,
				ratingAvg: Number(r.ratingAvg),
				cashInHandPaisa: Number(r.cashInHandPaisa),
				lastLocation: this.loc(r),
			})),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	async detail(admin: AuthAdmin, id: string): Promise<AdminRiderDetail> {
		const r = await this.prisma.riderProfile.findFirst({
			where: { id, ...this.scope(admin) },
			include: {
				user: { select: { fullName: true, phoneE164: true } },
				district: { select: { nameEn: true } },
				strikes: { orderBy: { createdAt: 'desc' }, take: 20 },
				deliveries: {
					orderBy: { id: 'desc' },
					take: 20,
					include: { order: { select: { orderNo: true, shop: { select: { name: true } } } } },
				},
			},
		});
		if (!r) throw AppError.notFound('RIDER_NOT_FOUND');
		const offersCount = await this.prisma.deliveryOffer.count({ where: { riderId: r.id } });
		return {
			id: r.id,
			userId: r.userId,
			name: r.user.fullName,
			phoneMasked: maskPhone(r.user.phoneE164),
			districtName: r.district.nameEn,
			vehicleClass: r.vehicleClass,
			vehicleNumber: r.vehicleNumber,
			status: r.status,
			availability: r.availability,
			trustTier: r.trustTier,
			completedCount: r.completedCount,
			ratingAvg: Number(r.ratingAvg),
			ratingCount: r.ratingCount,
			cashInHandPaisa: Number(r.cashInHandPaisa),
			maxParcelValuePaisa: Number(r.maxParcelValuePaisa),
			cashLimitPaisa: Number(r.cashLimitPaisa),
			declineCount: r.declineCount,
			offersCount,
			lastLocation: this.loc(r),
			strikes: r.strikes.map((s) => ({
				reason: s.reason,
				at: s.createdAt.toISOString(),
				deliveryId: s.deliveryId,
			})),
			recentJobs: r.deliveries.map((d) => ({
				deliveryId: d.id,
				orderNo: d.order.orderNo,
				status: d.status,
				shopName: d.order.shop.name,
				riderFeePaisa: Number(d.riderFeePaisa),
				cashCollectedPaisa: d.cashCollectedPaisa === null ? null : Number(d.cashCollectedPaisa),
				distanceM: d.distanceM,
				at: (d.deliveredAt ?? d.updatedAt).toISOString(),
			})),
		};
	}

	/** Suspend / reactivate / ban, or change tier (limits follow the tier settings). */
	async update(admin: AuthAdmin, id: string, body: z.output<typeof adminRiderUpdateBody>) {
		const r = await this.prisma.riderProfile.findFirst({ where: { id, ...this.scope(admin) } });
		if (!r) throw AppError.notFound('RIDER_NOT_FOUND');
		if (r.status === 'PENDING_VERIFICATION')
			throw AppError.conflict('RIDER_NOT_APPROVED', 'Approve the rider application first.');
		if (body.status === 'ACTIVE') {
			// A rider stopped with the whole account comes back when the account is restored (D-113).
			const owner = await this.prisma.user.findUnique({
				where: { id: r.userId },
				select: { status: true },
			});
			if (owner?.status !== 'ACTIVE')
				throw AppError.conflict(
					'ACCOUNT_NOT_ACTIVE',
					'This rider’s account is suspended or banned. Restore the account under Users first.',
				);
		}
		const tiers =
			((await this.settings.get('rider.tiers')) as TierLimits | undefined) ?? DEFAULT_TIER_LIMITS;
		const busy = await this.prisma.delivery.count({
			where: { riderId: r.id, status: { in: [...RIDER_BUSY] } },
		});
		if (body.status && body.status !== 'ACTIVE' && busy)
			throw AppError.conflict('RIDER_ON_JOB', 'Redispatch the rider’s current job first.');
		await this.prisma.$transaction(async (tx) => {
			if (body.status && body.status !== 'ACTIVE') {
				// Lock the rider row, then re-check: a job accepted meanwhile blocks the suspension.
				await tx.$queryRaw`SELECT id FROM rider_profiles WHERE id = ${r.id}::uuid FOR UPDATE`;
				const busyNow = await tx.delivery.count({
					where: { riderId: r.id, status: { in: [...RIDER_BUSY] } },
				});
				if (busyNow)
					throw AppError.conflict('RIDER_ON_JOB', 'Redispatch the rider’s current job first.');
			}
			await tx.riderProfile.update({
				where: { id: r.id },
				data: {
					...(body.status
						? {
								status: body.status,
								// Staff decided: stays until staff restore it, even if the account is restored.
								suspensionSource: body.status === 'ACTIVE' ? null : ('STAFF' as const),
								...(body.status !== 'ACTIVE' ? { availability: 'OFFLINE' as const } : {}),
							}
						: {}),
					...(body.trustTier
						? {
								trustTier: body.trustTier,
								maxParcelValuePaisa: BigInt(tiers[body.trustTier].maxParcelValuePaisa),
								cashLimitPaisa: BigInt(tiers[body.trustTier].cashLimitPaisa),
							}
						: {}),
				},
			});
			if (body.status && body.status !== 'ACTIVE')
				await this.outbox.add(tx, {
					aggregateType: 'rider',
					aggregateId: r.id,
					eventType: 'rider.suspended',
					payload: { riderId: r.id, userId: r.userId, reason: 'ADMIN' },
				});
		});
		return this.detail(admin, id);
	}

	/** Online riders and riders on a job, with a recent position (admin live map). */
	async map(admin: AuthAdmin) {
		const rows = await this.prisma.riderProfile.findMany({
			where: {
				...this.scope(admin),
				status: 'ACTIVE',
				availability: { in: ['ONLINE', 'ON_JOB'] },
				lastSeenAt: { gte: new Date(Date.now() - ONLINE_FRESH_MS) },
				lastLat: { not: null },
			},
			include: { user: { select: { fullName: true } } },
			take: 2000,
		});
		return {
			items: rows.map((r) => ({
				riderId: r.id,
				name: r.user.fullName,
				availability: r.availability,
				vehicleClass: r.vehicleClass,
				lat: r.lastLat as number,
				lng: r.lastLng as number,
				at: (r.lastSeenAt as Date).toISOString(),
			})),
		};
	}

	// ───────────────────────────── fee rules (4.4) ─────────────────────────────

	private assertDistrict(admin: AuthAdmin, districtId: string) {
		if (admin.districtIds.length && !admin.districtIds.includes(districtId))
			throw AppError.notFound('DISTRICT_NOT_FOUND');
	}

	private ruleView(r: {
		id: string;
		districtId: string;
		vehicleClass: VehicleClass;
		basePaisa: bigint;
		perKmPaisa: bigint;
		minPaisa: bigint;
		freeKm: number;
		platformCutBps: number;
		nightSurchargeBps: number;
		validFrom: Date;
	}): FeeRuleView {
		return {
			id: r.id,
			districtId: r.districtId,
			vehicleClass: r.vehicleClass,
			basePaisa: Number(r.basePaisa),
			perKmPaisa: Number(r.perKmPaisa),
			minPaisa: Number(r.minPaisa),
			freeKm: r.freeKm,
			platformCutBps: r.platformCutBps,
			nightSurchargeBps: r.nightSurchargeBps,
			validFrom: r.validFrom.toISOString(),
		};
	}

	/** The rule in force per vehicle for a district (newest valid one). */
	async feeRules(admin: AuthAdmin, districtId: string) {
		this.assertDistrict(admin, districtId);
		const district = await this.prisma.district.findUnique({
			where: { id: districtId },
			select: { id: true },
		});
		if (!district) throw AppError.notFound('DISTRICT_NOT_FOUND');
		const now = new Date();
		const items: FeeRuleView[] = [];
		for (const vehicle of VehicleClass.values) {
			const row = await this.prisma.deliveryFeeRule.findFirst({
				where: {
					districtId,
					vehicleClass: vehicle,
					validFrom: { lte: now },
					OR: [{ validTo: null }, { validTo: { gt: now } }],
				},
				orderBy: { validFrom: 'desc' },
			});
			if (row) items.push(this.ruleView(row));
		}
		return {
			items,
			defaults: VehicleClass.values.map((v) => ({ ...DEFAULT_DELIVERY_FEE_RULES[v] })),
		};
	}

	/**
	 * New prices for one vehicle in one district. Rules are never edited in place: the old rule is
	 * closed (valid_to = now) and a new one starts, so past orders keep their prices on record.
	 */
	async saveFeeRule(admin: AuthAdmin, body: z.output<typeof saveFeeRuleBody>) {
		this.assertDistrict(admin, body.districtId);
		if (body.minPaisa > 0 && body.basePaisa > body.minPaisa * 20)
			throw AppError.unprocessable(
				'FEE_RULE_SUSPICIOUS',
				'Base price looks too high compared to the minimum.',
			);
		const now = new Date();
		await this.prisma.$transaction(async (tx) => {
			await tx.deliveryFeeRule.updateMany({
				where: { districtId: body.districtId, vehicleClass: body.vehicleClass, validTo: null },
				data: { validTo: now },
			});
			await tx.deliveryFeeRule.create({
				data: {
					districtId: body.districtId,
					vehicleClass: body.vehicleClass,
					basePaisa: BigInt(body.basePaisa),
					perKmPaisa: BigInt(body.perKmPaisa),
					minPaisa: BigInt(body.minPaisa),
					freeKm: body.freeKm,
					platformCutBps: body.platformCutBps,
					nightSurchargeBps: body.nightSurchargeBps,
					validFrom: now,
				},
			});
		});
		return this.feeRules(admin, body.districtId);
	}

	/** Same function as checkout and dispatch, on a straight line of `distanceKm` road kilometres. */
	preview(body: z.output<typeof feePreviewBody>) {
		const start = { lat: 31.0, lng: 72.0 };
		// One degree of latitude ≈ 111.2 km; the road factor 1 makes "distanceKm" the road distance.
		const end = { lat: start.lat + body.distanceKm / 111.195, lng: start.lng };
		const at = body.night ? new Date('2026-01-01T17:00:00Z') : new Date('2026-01-01T07:00:00Z');
		const q = deliveryFee({ pickup: start, drop: end, rule: { ...body }, at, roadFactor: 1 });
		return {
			feePaisa: q.feePaisa,
			platformCutPaisa: q.platformCutPaisa,
			riderFeePaisa: q.riderFeePaisa,
			roadKm: Math.round(q.roadMeters / 100) / 10,
		};
	}
}
