/**
 * "Open your shop" (docs/plan/05 §4.1, 10 §3.3): draft → photos & details → submit → staff review.
 *
 *  - The shop must be inside a live service area (pin AND shop-front photo location).
 *  - CNIC is stored encrypted (AES-256-GCM) plus an HMAC fingerprint for "one CNIC = one shop"
 *    and the ban list. The plain number is never stored, logged or returned to the app.
 *  - Payout account numbers are encrypted; only the last 4 digits are ever shown.
 *  - KYC photos live in the PRIVATE bucket (files purpose KYC); this module only links them.
 */
import { Injectable } from '@nestjs/common';
import {
	type MyShopResponse,
	type MyVerificationView,
	REAPPLY_AFTER_DAYS,
	SHOP_REQUIRED_DOCS,
	type ShopView,
	VERIFICATION_EDITABLE,
	type attachDocumentBody,
	type createShopBody,
	type shopSettingsBody,
	isShopOpenAt,
	maskCnic,
	pakistanDate,
	normalisePkMobile,
	type updateOnboardingBody,
	verificationMachine,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { requireAccountType } from '../auth/account-type.js';
import { AppError } from '../common/app-error.js';
import { decrypt, encrypt, hmac } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from '../events/outbox.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { GeoService } from '../geo/geo.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { ShopReliabilityService } from './reliability.service.js';
import { findMyShop, shopHoliday, shopHolidayView } from './shop-access.js';

/** In-progress or approved applications block the same CNIC on another shop. */
export const CNIC_HOLDING_STATUSES = [
	'SUBMITTED',
	'UNDER_REVIEW',
	'NEEDS_INFO',
	'APPROVED',
] as const;
const MIN_AGE_YEARS = 18;

type Shop = NonNullable<Awaited<ReturnType<typeof findMyShop>>>;

export function ageInYears(dateOfBirth: Date, now = new Date()): number {
	let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
	const beforeBirthday =
		now.getUTCMonth() < dateOfBirth.getUTCMonth() ||
		(now.getUTCMonth() === dateOfBirth.getUTCMonth() &&
			now.getUTCDate() < dateOfBirth.getUTCDate());
	if (beforeBirthday) age -= 1;
	return age;
}

function slugify(name: string): string {
	const base = name
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40);
	const suffix = Math.random().toString(36).slice(2, 7);
	return base ? `${base}-${suffix}` : `shop-${suffix}`;
}

@Injectable()
export class OnboardingService {
	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly geo: GeoService,
		private readonly outbox: OutboxService,
		private readonly reliability: ShopReliabilityService,
	) {}

	cnicHmac(cnic13: string) {
		return hmac(this.env.CNIC_HMAC_SECRET, cnic13);
	}

	async myShop(user: AuthUser): Promise<MyShopResponse> {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) return { shop: null, verification: null };
		const request = await this.latestRequest(this.prisma, shop.id);
		return {
			shop: await this.shopView(shop),
			verification: request ? await this.verificationView(request) : null,
		};
	}

	async create(user: AuthUser, body: z.output<typeof createShopBody>): Promise<MyShopResponse> {
		requireAccountType(user, 'SHOP_OWNER');
		if (await findMyShop(this.prisma, user))
			throw AppError.conflict(
				'SHOP_EXISTS',
				'You already have a shop. Continue your application instead.',
			);
		const place = await this.requireServiceArea(body.lat, body.lng);
		try {
			await this.createDraft(user, body, place);
		} catch (error) {
			// Two taps at once: the second hits the one-shop-per-owner rule in the database.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict(
					'SHOP_EXISTS',
					'You already have a shop. Continue your application instead.',
				);
			throw error;
		}
		return this.myShop(user);
	}

	private async createDraft(user: AuthUser, body: z.output<typeof createShopBody>, place: string) {
		await this.prisma.$transaction(async (tx) => {
			const shop = await tx.shop.create({
				data: {
					ownerUserId: user.id,
					districtId: place,
					name: body.name,
					nameUr: body.nameUr ?? null,
					slug: slugify(body.name),
					shopType: body.shopType,
					phonePublic: body.phonePublic ?? null,
					landmarkText: body.landmarkText,
					addressText: body.addressText ?? null,
					lat: body.lat,
					lng: body.lng,
					status: 'PENDING_VERIFICATION',
				},
			});
			await tx.userRole.upsert({
				where: { userId_role: { userId: user.id, role: 'SHOP_OWNER' } },
				create: { userId: user.id, role: 'SHOP_OWNER' },
				update: {},
			});
			await tx.verificationRequest.create({
				data: {
					subjectType: 'SHOP',
					subjectId: shop.id,
					userId: user.id,
					status: 'DRAFT',
					version: 1,
				},
			});
		});
	}

	async update(
		user: AuthUser,
		body: z.output<typeof updateOnboardingBody>,
	): Promise<MyShopResponse> {
		const { shop, request } = await this.editable(user);
		const districtId =
			body.lat !== undefined && body.lng !== undefined
				? await this.requireServiceArea(body.lat, body.lng)
				: undefined;
		await this.prisma.$transaction(async (tx) => {
			await tx.shop.update({
				where: { id: shop.id },
				data: {
					name: body.name,
					nameUr: body.nameUr,
					shopType: body.shopType,
					phonePublic: body.phonePublic,
					landmarkText: body.landmarkText,
					addressText: body.addressText,
					lat: body.lat,
					lng: body.lng,
					districtId,
				},
			});
			if (body.hours) {
				await tx.shopHours.deleteMany({ where: { shopId: shop.id } });
				await tx.shopHours.createMany({
					data: body.hours.map((h) => ({
						shopId: shop.id,
						...h,
						opensAt: h.closed ? null : h.opensAt,
						closesAt: h.closed ? null : h.closesAt,
					})),
				});
			}
			if (body.cnic || body.fullNameOnCnic || body.dateOfBirth) {
				await tx.verificationRequest.update({
					where: { id: request.id },
					data: {
						...(body.cnic
							? {
									cnicEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, body.cnic),
									cnicHmac: this.cnicHmac(body.cnic),
								}
							: {}),
						fullNameOnCnic: body.fullNameOnCnic,
						dateOfBirth: body.dateOfBirth ? new Date(`${body.dateOfBirth}T00:00:00Z`) : undefined,
					},
				});
			}
			if (body.payout) await this.savePayout(tx, shop.id, body.payout);
		});
		return this.myShop(user);
	}

	async attachDocument(
		user: AuthUser,
		body: z.output<typeof attachDocumentBody>,
	): Promise<MyShopResponse> {
		const { request } = await this.editable(user);
		const file = await this.prisma.file.findFirst({
			where: { id: body.fileId, ownerUserId: user.id },
		});
		if (!file) throw AppError.notFound('FILE_NOT_FOUND');
		if (file.purpose !== 'KYC')
			throw AppError.unprocessable(
				'FILE_WRONG_PURPOSE',
				'Upload this photo as a verification (KYC) photo.',
			);
		if (file.status === 'REJECTED')
			throw AppError.unprocessable(
				'FILE_REJECTED',
				file.rejectReason ?? 'This photo was rejected. Please take it again.',
			);
		await this.prisma.$transaction(async (tx) => {
			await tx.verificationDocument.deleteMany({
				where: { requestId: request.id, docType: body.docType },
			});
			await tx.verificationDocument.create({
				data: {
					requestId: request.id,
					docType: body.docType,
					fileId: file.id,
					capturedLat: body.capturedLat ?? null,
					capturedLng: body.capturedLng ?? null,
					capturedAt: body.capturedAt ? new Date(body.capturedAt) : null,
				},
			});
		});
		return this.myShop(user);
	}

	async submit(user: AuthUser): Promise<MyShopResponse> {
		const { shop, request } = await this.editable(user);
		const view = await this.verificationView(request);
		if (view.missing.length)
			throw AppError.unprocessable(
				'VERIFICATION_INCOMPLETE',
				'Some details or photos are still missing.',
				{
					missing: view.missing,
				},
			);
		if (request.dateOfBirth && ageInYears(request.dateOfBirth) < MIN_AGE_YEARS)
			throw AppError.unprocessable('UNDERAGE', 'Shop owners must be at least 18 years old.');
		await this.requireServiceArea(shop.lat, shop.lng);
		const front = await this.prisma.verificationDocument.findFirstOrThrow({
			where: { requestId: request.id, docType: 'SHOP_FRONT' },
			include: { file: true },
		});
		const photoLat = front.file.capturedLat ?? front.capturedLat;
		const photoLng = front.file.capturedLng ?? front.capturedLng;
		if (
			photoLat === null ||
			photoLng === null ||
			!(await this.geo.resolve(photoLat, photoLng)).inServiceArea
		)
			throw AppError.unprocessable(
				'SHOP_PHOTO_LOCATION',
				'Take the shop-front photo at your shop, with location turned on.',
			);
		const fingerprint = request.cnicHmac as Uint8Array<ArrayBuffer>;
		await this.prisma.$transaction(async (tx) => {
			// Serialise submissions of the same CNIC so two shops cannot slip through together.
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(encode(${fingerprint}::bytea, 'hex')))`;
			await this.assertCnicFree(tx, fingerprint, shop.id);
			verificationMachine.assert(request.status, 'SUBMITTED', 'SHOP');
			const moved = await tx.verificationRequest.updateMany({
				where: { id: request.id, status: request.status },
				data: {
					status: 'SUBMITTED',
					submittedAt: new Date(),
					reviewerAdminId: null,
					claimedAt: null,
					// The earlier "needs info" note is answered now; don't show it next to the next decision.
					decisionCode: null,
					decisionReason: null,
					decisionDetails: Prisma.DbNull,
					decidedAt: null,
				},
			});
			if (moved.count !== 1)
				throw AppError.conflict(
					'VERIFICATION_CHANGED',
					'Your application changed. Please refresh.',
				);
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: 'shop.verification.submitted',
				payload: { shopId: shop.id, verificationId: request.id, attempt: request.version },
			});
		});
		return this.myShop(user);
	}

	/**
	 * Shop settings (D-056): pause/resume orders, working hours, delivery mode, minimum order and
	 * delivery range. Open-now = inside these hours and not paused.
	 */
	async updateSettings(
		user: AuthUser,
		body: z.output<typeof shopSettingsBody>,
	): Promise<MyShopResponse> {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		if (shop.status === 'SUSPENDED' || shop.status === 'CLOSED')
			throw AppError.forbidden(
				'SHOP_NOT_ACTIVE',
				'Your shop is not active. Please contact support.',
			);
		if (body.autoAccept && !shop.autoAccept) {
			const check = await this.reliability.check(shop.id);
			if (shop.status !== 'ACTIVE' || !check.allowed)
				throw AppError.unprocessable(
					'AUTO_ACCEPT_NOT_ALLOWED',
					'Auto-accept opens after 20 delivered orders and when you accept at least 90 % of orders.',
					check,
				);
		}
		if (body.holiday && body.holiday.to < pakistanDate(new Date()))
			throw AppError.unprocessable(
				'HOLIDAY_IN_PAST',
				'The last holiday day has already passed. Please choose new dates.',
			);
		await this.prisma.$transaction(async (tx) => {
			await tx.shop.update({
				where: { id: shop.id },
				data: {
					isOpen: body.isOpen,
					autoAccept: body.autoAccept,
					...(body.holiday === undefined
						? {}
						: body.holiday === null
							? { holidayFrom: null, holidayTo: null, holidayNote: null }
							: {
									holidayFrom: new Date(`${body.holiday.from}T00:00:00Z`),
									holidayTo: new Date(`${body.holiday.to}T00:00:00Z`),
									holidayNote: body.holiday.note || null,
								}),
					deliveryMode: body.deliveryMode,
					minOrderPaisa: body.minOrderPaisa === undefined ? undefined : BigInt(body.minOrderPaisa),
					maxDeliveryKm: body.maxDeliveryKm,
				},
			});
			if (body.hours) {
				await tx.shopHours.deleteMany({ where: { shopId: shop.id } });
				await tx.shopHours.createMany({
					data: body.hours.map((h) => ({
						shopId: shop.id,
						weekday: h.weekday,
						opensAt: h.closed ? null : h.opensAt,
						closesAt: h.closed ? null : h.closesAt,
						closed: h.closed,
					})),
				});
			}
		});
		return this.myShop(user);
	}

	/** Banned CNIC → 403; CNIC on another shop's live or approved application → 409. */
	async assertCnicFree(
		db: Db,
		fingerprint: Uint8Array<ArrayBuffer>,
		shopId: string,
		subjectType: 'SHOP' | 'RIDER' = 'SHOP',
	): Promise<void> {
		const banned = await db.bannedIdentity.findFirst({ where: { cnicHmac: fingerprint } });
		if (banned)
			throw AppError.forbidden(
				'CNIC_BLOCKED',
				'This CNIC cannot be used on QareebGo. Please contact support.',
			);
		const other = await db.verificationRequest.count({
			where: {
				subjectType,
				cnicHmac: fingerprint,
				subjectId: { not: shopId },
				status: { in: [...CNIC_HOLDING_STATUSES] },
			},
		});
		if (other)
			throw AppError.conflict(
				'CNIC_IN_USE',
				subjectType === 'RIDER'
					? 'This CNIC is already used by another rider. One person can have one rider account.'
					: 'This CNIC is already used by another shop. One person can have one shop.',
			);
	}

	async reapply(user: AuthUser): Promise<MyShopResponse> {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		const request = await this.latestRequest(this.prisma, shop.id);
		if (!request || request.status !== 'REJECTED')
			throw AppError.conflict('NOT_REJECTED', 'Only a rejected application can be started again.');
		const allowedFrom = this.reapplyAfter(request);
		if (allowedFrom && allowedFrom.getTime() > Date.now())
			throw AppError.conflict('REAPPLY_TOO_SOON', 'You can apply again later.', {
				reapplyAfter: allowedFrom.toISOString(),
			});
		verificationMachine.assert('REJECTED', 'DRAFT', 'SHOP');
		await this.prisma.verificationRequest.create({
			data: {
				subjectType: 'SHOP',
				subjectId: shop.id,
				userId: user.id,
				status: 'DRAFT',
				version: request.version + 1,
				cnicEnc: request.cnicEnc,
				cnicHmac: request.cnicHmac,
				fullNameOnCnic: request.fullNameOnCnic,
				dateOfBirth: request.dateOfBirth,
			},
		});
		return this.myShop(user);
	}

	// ───────────────────────────── helpers ─────────────────────────────

	private async editable(user: AuthUser) {
		const shop = await findMyShop(this.prisma, user);
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND', 'You do not have a shop yet.');
		const request = await this.latestRequest(this.prisma, shop.id);
		if (!request || !VERIFICATION_EDITABLE.includes(request.status))
			throw AppError.conflict(
				'VERIFICATION_LOCKED',
				'Your application is being reviewed and cannot be changed now.',
			);
		return { shop, request };
	}

	async latestRequest(db: Db, shopId: string) {
		return db.verificationRequest.findFirst({
			where: { subjectType: 'SHOP', subjectId: shopId },
			orderBy: { version: 'desc' },
		});
	}

	/** Returns the district id of the live service area containing the point, or throws 422. */
	private async requireServiceArea(lat: number, lng: number): Promise<string> {
		const place = await this.geo.resolve(lat, lng);
		if (!place.inServiceArea || !place.district)
			throw AppError.unprocessable(
				'OUTSIDE_SERVICE_AREA',
				'QareebGo is not available at this location yet.',
			);
		return place.district.id;
	}

	private async savePayout(
		db: Db,
		shopId: string,
		payout: NonNullable<z.output<typeof updateOnboardingBody>['payout']>,
	): Promise<void> {
		const raw = (payout.accountNumber ?? '').replace(/[\s-]/g, '').toUpperCase();
		const number =
			payout.method === 'JAZZCASH' || payout.method === 'EASYPAISA'
				? (normalisePkMobile(raw) ?? raw)
				: raw;
		await db.payoutAccount.updateMany({
			where: { ownerType: 'SHOP', ownerId: shopId, isActive: true },
			data: { isActive: false },
		});
		await db.payoutAccount.create({
			data: {
				ownerType: 'SHOP',
				ownerId: shopId,
				method: payout.method,
				accountTitle: payout.accountTitle,
				accountNumberEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, number),
				accountLast4: payout.method === 'OFFICE' ? '----' : number.slice(-4),
				bankName: payout.method === 'BANK' ? (payout.bankName ?? null) : null,
			},
		});
	}

	reapplyAfter(request: { status: string; decidedAt: Date | null }): Date | null {
		if (request.status !== 'REJECTED' || !request.decidedAt) return null;
		return new Date(request.decidedAt.getTime() + REAPPLY_AFTER_DAYS * 86_400_000);
	}

	async shopView(shop: Shop): Promise<ShopView> {
		const hours = await this.prisma.shopHours.findMany({
			where: { shopId: shop.id },
			orderBy: { weekday: 'asc' },
		});
		return {
			id: shop.id,
			name: shop.name,
			nameUr: shop.nameUr,
			shopType: shop.shopType,
			phonePublic: shop.phonePublic,
			landmarkText: shop.landmarkText,
			addressText: shop.addressText,
			lat: shop.lat,
			lng: shop.lng,
			districtId: shop.districtId,
			status: shop.status,
			isOpen: shop.isOpen,
			isOpenNow: isShopOpenAt(
				{ isOpen: shop.isOpen, hours, holiday: shopHoliday(shop) },
				new Date(),
			),
			deliveryMode: shop.deliveryMode,
			minOrderPaisa: Number(shop.minOrderPaisa),
			maxDeliveryKm: shop.maxDeliveryKm,
			holiday: shopHolidayView(shop, new Date()),
			autoAccept: shop.autoAccept,
			autoAcceptCheck: await this.reliability.check(shop.id),
			hours: hours.map((h) => ({
				weekday: h.weekday,
				opensAt: h.opensAt,
				closesAt: h.closesAt,
				closed: h.closed,
			})),
		};
	}

	decryptCnic(cnicEnc: Uint8Array | null): string | null {
		return cnicEnc ? decrypt(this.env.DATA_ENCRYPTION_KEY, cnicEnc) : null;
	}

	async activePayout(shopId: string) {
		return this.prisma.payoutAccount.findFirst({
			where: { ownerType: 'SHOP', ownerId: shopId, isActive: true },
			orderBy: { createdAt: 'desc' },
		});
	}

	async verificationView(
		request: NonNullable<Awaited<ReturnType<OnboardingService['latestRequest']>>>,
	): Promise<MyVerificationView> {
		const docs = await this.prisma.verificationDocument.findMany({
			where: { requestId: request.id },
			include: { file: { select: { status: true, capturedLat: true, capturedAt: true } } },
		});
		const payout = await this.activePayout(request.subjectId);
		const cnic = this.decryptCnic(request.cnicEnc);
		const missing: string[] = [];
		if (!cnic) missing.push('cnic');
		if (!request.fullNameOnCnic) missing.push('fullNameOnCnic');
		if (!request.dateOfBirth) missing.push('dateOfBirth');
		for (const type of SHOP_REQUIRED_DOCS) {
			const doc = docs.find((d) => d.docType === type);
			if (!doc) missing.push(`photo:${type}`);
			// A photo the server rejected (blurry, too small) must be taken again, not waited for.
			else if (doc.file.status === 'REJECTED') missing.push(`photo:${type}`);
			else if (doc.file.status !== 'READY') missing.push(`photoProcessing:${type}`);
		}
		const front = docs.find((d) => d.docType === 'SHOP_FRONT');
		if (front && front.file.capturedLat === null && front.capturedLat === null)
			missing.push('shopPhotoLocation');
		if (!payout) missing.push('payout');
		const details = (request.decisionDetails as { items?: string[] } | null) ?? null;
		return {
			id: request.id,
			status: request.status,
			attempt: request.version,
			submittedAt: request.submittedAt?.toISOString() ?? null,
			decidedAt: request.decidedAt?.toISOString() ?? null,
			decisionCode: request.decisionCode,
			decisionReason: request.decisionReason,
			needsInfoItems: request.status === 'NEEDS_INFO' ? (details?.items ?? []) : [],
			reapplyAfter: this.reapplyAfter(request)?.toISOString() ?? null,
			cnicMasked: cnic ? maskCnic(cnic) : null,
			fullNameOnCnic: request.fullNameOnCnic,
			dateOfBirth: request.dateOfBirth?.toISOString().slice(0, 10) ?? null,
			documents: docs.map((d) => ({
				docType: d.docType,
				fileId: d.fileId,
				fileStatus: d.file.status,
				capturedAt: (d.file.capturedAt ?? d.capturedAt)?.toISOString() ?? null,
				hasLocation: d.file.capturedLat !== null || d.capturedLat !== null,
			})),
			payout: payout
				? {
						method: payout.method,
						accountTitle: payout.accountTitle,
						accountLast4: payout.accountLast4,
						bankName: payout.bankName,
					}
				: null,
			missing,
		};
	}
}
