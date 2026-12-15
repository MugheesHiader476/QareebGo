/**
 * What the shop, the buyer and staff see of a rider job (docs/plan/05 §2.3 data visibility,
 * 08 §5–6). Plugged into OrdersService so order screens carry their delivery block.
 *
 *  - Rider card (name, vehicle, rating; phone while the job is active) once a rider is assigned.
 *  - Shop: pickup code while the rider is coming / waiting; return code once the parcel comes back;
 *    rider position from assignment on.
 *  - Buyer: rider position only after pickup (saves data, 08 §5) — the delivery code too.
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
	type AdminDeliveryView,
	type BuyerDeliveryView,
	type DeliveryStatus,
	maskPhone,
	type RiderCard,
	type RiderLocationView,
	type ShopDeliveryView,
} from '@qareebgo/shared';
import { decrypt } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { type DeliveryViewProvider, OrdersService } from '../orders/orders.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { RIDER_VISIBLE } from './delivery-state.js';
import { DispatchService } from './dispatch.service.js';

/** A position older than this is shown as "last seen" by the app; older than 30 min is hidden. */
const HIDE_LOCATION_AFTER_MS = 30 * 60_000;

const riderInclude = {
	rider: { include: { user: { select: { fullName: true, phoneE164: true } } } },
} as const;

@Injectable()
export class DeliveryViewsService implements DeliveryViewProvider, OnModuleInit {
	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly orders: OrdersService,
		private readonly dispatch: DispatchService,
	) {}

	onModuleInit(): void {
		this.orders.useDeliveryViews(this);
	}

	private card(d: {
		status: DeliveryStatus;
		rider: {
			vehicleClass: RiderCard['vehicleClass'];
			vehicleNumber: string | null;
			ratingAvg: unknown;
			ratingCount: number;
			user: { fullName: string | null; phoneE164: string };
		} | null;
	}): RiderCard | null {
		if (!d.rider || !RIDER_VISIBLE.includes(d.status)) return null;
		return {
			name: d.rider.user.fullName ?? '—',
			phone: d.rider.user.phoneE164,
			vehicleClass: d.rider.vehicleClass,
			vehicleNumber: d.rider.vehicleNumber,
			ratingAvg: Number(d.rider.ratingAvg),
			ratingCount: d.rider.ratingCount,
			verified: true,
		};
	}

	private location(
		rider: { lastLat: number | null; lastLng: number | null; lastSeenAt: Date | null } | null,
	): RiderLocationView | null {
		if (!rider || rider.lastLat === null || rider.lastLng === null || !rider.lastSeenAt)
			return null;
		if (Date.now() - rider.lastSeenAt.getTime() > HIDE_LOCATION_AFTER_MS) return null;
		return { lat: rider.lastLat, lng: rider.lastLng, at: rider.lastSeenAt.toISOString() };
	}

	private code(enc: Uint8Array | null): string | null {
		return enc ? decrypt(this.env.DATA_ENCRYPTION_KEY, enc) : null;
	}

	async forBuyer(orderId: string): Promise<BuyerDeliveryView | null> {
		const d = await this.prisma.delivery.findUnique({ where: { orderId }, include: riderInclude });
		if (!d || d.status === 'CANCELLED') return null;
		const afterPickup = d.status === 'PICKED_UP' || d.status === 'AT_DROP';
		return {
			status: d.status,
			rider: this.card(d),
			riderLocation: afterPickup ? this.location(d.rider) : null,
			shopPoint: afterPickup ? { lat: d.pickupLat, lng: d.pickupLng } : null,
			dropPoint: afterPickup ? { lat: d.dropLat, lng: d.dropLng } : null,
		};
	}

	async forShop(orderId: string): Promise<ShopDeliveryView | null> {
		const d = await this.prisma.delivery.findUnique({ where: { orderId }, include: riderInclude });
		if (!d) return null;
		return {
			id: d.id,
			status: d.status,
			vehicleClass: d.requiredVehicle,
			riderFeePaisa: Number(d.riderFeePaisa),
			bumpPaisa: Number(d.bumpPaisa),
			cashToCollectPaisa: Number(d.cashToCollectPaisa),
			cashToReturn:
				d.status === 'DELIVERED' && Number(d.cashCollectedPaisa ?? 0n) > 0 && !d.cashHandedOverAt,
			searchingSince: d.searchingSince?.toISOString() ?? null,
			wave: d.currentWave,
			rider: this.card(d),
			pickupCode:
				d.status === 'ASSIGNED' || d.status === 'AT_PICKUP' ? this.code(d.pickupCodeEnc) : null,
			returnCode:
				d.status === 'FAILED' || d.status === 'RETURNING' ? this.code(d.returnCodeEnc) : null,
			riderLocation: RIDER_VISIBLE.includes(d.status) ? this.location(d.rider) : null,
			shopPoint: { lat: d.pickupLat, lng: d.pickupLng },
			dropPoint: { lat: d.dropLat, lng: d.dropLng },
			failureReason: d.failureReason,
			canRetry: d.status === 'NO_RIDER_FOUND',
			canCancel: d.status === 'SEARCHING' || d.status === 'NO_RIDER_FOUND',
		};
	}

	async forAdmin(orderId: string): Promise<AdminDeliveryView | null> {
		const d = await this.prisma.delivery.findUnique({
			where: { orderId },
			include: {
				...riderInclude,
				offers: {
					include: { rider: { include: { user: { select: { fullName: true } } } } },
					orderBy: { sentAt: 'asc' },
				},
				proofs: { orderBy: { takenAt: 'asc' } },
				calls: { orderBy: { initiatedAt: 'asc' } },
			},
		});
		if (!d) return null;
		const trail = await this.prisma.locationPing.findMany({
			where: { deliveryId: d.id },
			orderBy: { createdAt: 'asc' },
			take: 1000,
			select: { lat: true, lng: true, createdAt: true },
		});
		// Permanent history (D-112, D-116) with the riders' names (one query for all of them).
		const events = await this.prisma.deliveryEvent.findMany({
			where: { deliveryId: d.id },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
		});
		const riderIds = [
			...new Set(events.flatMap((e) => [e.riderId, e.previousRiderId]).filter((x) => x !== null)),
		];
		const names = new Map(
			(
				await this.prisma.riderProfile.findMany({
					where: { id: { in: riderIds } },
					select: { id: true, user: { select: { fullName: true } } },
				})
			).map((r) => [r.id, r.user.fullName]),
		);
		const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
		return {
			id: d.id,
			status: d.status,
			vehicleClass: d.requiredVehicle,
			sizeClass: d.sizeClass,
			declaredValuePaisa: Number(d.declaredValuePaisa),
			riderFeePaisa: Number(d.riderFeePaisa),
			platformCutPaisa: Number(d.platformDeliveryCutPaisa),
			bumpPaisa: Number(d.bumpPaisa),
			cashToCollectPaisa: Number(d.cashToCollectPaisa),
			cashCollectedPaisa: d.cashCollectedPaisa === null ? null : Number(d.cashCollectedPaisa),
			cashHandedOverAt: d.cashHandedOverAt?.toISOString() ?? null,
			wave: d.currentWave,
			searchingSince: d.searchingSince?.toISOString() ?? null,
			pickup: { lat: d.pickupLat, lng: d.pickupLng },
			drop: { lat: d.dropLat, lng: d.dropLng },
			rider: d.rider
				? {
						id: d.rider.id,
						name: d.rider.user.fullName,
						phoneMasked: maskPhone(d.rider.user.phoneE164),
					}
				: null,
			failureReason: d.failureReason,
			offers: d.offers.map((o) => ({
				riderId: o.riderId,
				riderName: o.rider.user.fullName,
				wave: o.wave,
				distanceM: o.distanceM,
				response: o.response,
				sentAt: o.sentAt.toISOString(),
				respondedAt: o.respondedAt?.toISOString() ?? null,
			})),
			proofs: d.proofs.map((p) => ({
				kind: p.kind,
				fileId: p.fileId,
				lat: p.lat,
				lng: p.lng,
				at: p.takenAt.toISOString(),
			})),
			calls: d.calls.map((c) => ({
				from: c.callerRole,
				to: c.calleeRole,
				at: c.initiatedAt.toISOString(),
			})),
			trail: trail.map((p) => ({ lat: p.lat, lng: p.lng, at: p.createdAt.toISOString() })),
			history: events.map((e) => ({
				from: e.fromStatus,
				to: e.toStatus,
				actor: e.actorType,
				riderName: nameOf(e.riderId),
				previousRiderName: nameOf(e.previousRiderId),
				reason: e.reason,
				at: e.createdAt.toISOString(),
			})),
			canAssign: d.status === 'SEARCHING' || d.status === 'NO_RIDER_FOUND',
			canRedispatch:
				d.status === 'ASSIGNED' || d.status === 'AT_PICKUP' || d.status === 'NO_RIDER_FOUND',
		};
	}

	beforeSelfDelivery(tx: Db, orderId: string): Promise<void> {
		return this.dispatch.beforeSelfDelivery(tx, orderId);
	}
}
