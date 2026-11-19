/**
 * Staff side of shop verification (docs/plan/05 §4.1, 11 Verification).
 *
 *  - Queue oldest first; staff limited to districts see only those districts.
 *  - A reviewer CLAIMS an application (lock for REVIEW_CLAIM_MINUTES) so two people never work on
 *    the same case; only the claimer can decide.
 *  - Approve needs every checklist item ticked; reject needs a reason code + text.
 *  - KYC photos are never handed out as links: the API streams a watermarked copy (staff email +
 *    time) and writes `kyc.document.view` to the audit log for every view (D-048).
 */
import { Injectable } from '@nestjs/common';
import {
	type AdminVerificationDetail,
	REVIEW_CLAIM_MINUTES,
	type VerificationQueueItem,
	type approveVerificationBody,
	formatCnic,
	haversineMeters,
	maskCnic,
	maskPhone,
	type needsInfoBody,
	type rejectVerificationBody,
	searchKey,
	verificationMachine,
} from '@qareebgo/shared';
import sharp from 'sharp';
import type { z } from 'zod';
import { AuditService } from '../admin/audit.service.js';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { OutboxService } from '../events/outbox.service.js';
import { StorageService } from '../files/storage.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { GeoService } from '../geo/geo.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ageInYears, CNIC_HOLDING_STATUSES, OnboardingService } from './onboarding.service.js';

type Meta = { ip?: string; requestId?: string };

const claimLapsed = (claimedAt: Date | null) =>
	!claimedAt || Date.now() - claimedAt.getTime() > REVIEW_CLAIM_MINUTES * 60_000;

@Injectable()
export class VerificationAdminService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly onboarding: OnboardingService,
		private readonly geo: GeoService,
		private readonly storage: StorageService,
		private readonly outbox: OutboxService,
		private readonly audit: AuditService,
	) {}

	/** Staff with district limits only see shops in those districts. */
	private districtFilter(admin: AuthAdmin) {
		return admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {};
	}

	async queue(
		admin: AuthAdmin,
		query: { status?: string; districtId?: string; limit: number; cursor?: string },
	): Promise<{ items: VerificationQueueItem[]; nextCursor: string | null }> {
		const cursor = query.cursor && /^[0-9a-f-]{36}$/i.test(query.cursor) ? query.cursor : undefined;
		// One join for just this page (never load every shop): status + district filters, oldest first.
		const statuses = query.status ? [query.status] : ['SUBMITTED', 'UNDER_REVIEW'];
		const districts = [
			...(admin.districtIds.length ? [admin.districtIds] : []),
			...(query.districtId ? [[query.districtId]] : []),
		];
		const ids = await this.prisma.$queryRaw<{ id: string }[]>`
			SELECT vr.id FROM verification_requests vr
			JOIN shops s ON s.id = vr.subject_id
			WHERE vr.subject_type = 'SHOP'
			  AND vr.status::text = ANY(${statuses}::text[])
			  ${
					districts.length
						? Prisma.sql`AND ${Prisma.join(
								districts.map((d) => Prisma.sql`s.district_id = ANY(${d}::uuid[])`),
								' AND ',
							)}`
						: Prisma.empty
				}
			  ${cursor ? Prisma.sql`AND vr.id > ${cursor}::uuid` : Prisma.empty}
			ORDER BY vr.id
			LIMIT ${query.limit + 1}`;
		const rows = await this.prisma.verificationRequest.findMany({
			where: { id: { in: ids.map((r) => r.id) } },
			orderBy: { id: 'asc' },
		});
		const shops = await this.prisma.shop.findMany({
			where: { id: { in: rows.map((r) => r.subjectId) } },
			select: { id: true, name: true, districtId: true, district: { select: { nameEn: true } } },
		});
		const shopById = new Map(shops.map((s) => [s.id, s]));
		const page = rows.slice(0, query.limit);
		const reviewers = await this.reviewerEmails(page.map((r) => r.reviewerAdminId));
		return {
			items: page.map((r) => {
				const shop = shopById.get(r.subjectId);
				return {
					id: r.id,
					status: r.status,
					attempt: r.version,
					shopId: r.subjectId,
					shopName: shop?.name ?? '',
					districtId: shop?.districtId ?? '',
					districtName: shop?.district.nameEn ?? '',
					submittedAt: r.submittedAt?.toISOString() ?? null,
					waitingMinutes: r.submittedAt
						? Math.floor((Date.now() - r.submittedAt.getTime()) / 60_000)
						: null,
					reviewer: r.reviewerAdminId
						? { id: r.reviewerAdminId, email: reviewers.get(r.reviewerAdminId) ?? '' }
						: null,
					claimedAt: r.claimedAt?.toISOString() ?? null,
				};
			}),
			nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
		};
	}

	/** Loads a shop application the staff member may see (404 otherwise, never 403). */
	private async load(admin: AuthAdmin, id: string) {
		const request = await this.prisma.verificationRequest.findFirst({
			where: { id, subjectType: 'SHOP' },
		});
		if (!request) throw AppError.notFound('VERIFICATION_NOT_FOUND');
		const shop = await this.prisma.shop.findFirst({
			where: { id: request.subjectId, ...this.districtFilter(admin) },
			include: { district: { select: { nameEn: true } }, owner: true },
		});
		if (!shop) throw AppError.notFound('VERIFICATION_NOT_FOUND');
		return { request, shop };
	}

	async detail(admin: AuthAdmin, id: string): Promise<AdminVerificationDetail> {
		const { request, shop } = await this.load(admin, id);
		const docs = await this.prisma.verificationDocument.findMany({
			where: { requestId: request.id },
			include: { file: true },
			orderBy: { createdAt: 'asc' },
		});
		const payout = await this.onboarding.activePayout(shop.id);
		const cnic = this.onboarding.decryptCnic(request.cnicEnc);
		const front = docs.find((d) => d.docType === 'SHOP_FRONT');
		const photoLat = front ? (front.file.capturedLat ?? front.capturedLat) : null;
		const photoLng = front ? (front.file.capturedLng ?? front.capturedLng) : null;
		const fingerprint = request.cnicHmac as Uint8Array<ArrayBuffer> | null;
		const [banned, usedElsewhere, pin, photoPlace, history, reviewers] = await Promise.all([
			fingerprint ? this.prisma.bannedIdentity.count({ where: { cnicHmac: fingerprint } }) : 0,
			fingerprint
				? this.prisma.verificationRequest.count({
						where: {
							subjectType: 'SHOP',
							cnicHmac: fingerprint,
							subjectId: { not: shop.id },
							status: { in: [...CNIC_HOLDING_STATUSES] },
						},
					})
				: 0,
			this.geo.resolve(shop.lat, shop.lng),
			photoLat !== null && photoLng !== null ? this.geo.resolve(photoLat, photoLng) : null,
			this.prisma.verificationRequest.findMany({
				where: { subjectType: 'SHOP', subjectId: shop.id, id: { not: request.id } },
				orderBy: { version: 'desc' },
			}),
			this.reviewerEmails([request.reviewerAdminId]),
		]);
		const shopView = await this.onboarding.shopView(shop);
		return {
			id: request.id,
			status: request.status,
			attempt: request.version,
			submittedAt: request.submittedAt?.toISOString() ?? null,
			decidedAt: request.decidedAt?.toISOString() ?? null,
			decisionCode: request.decisionCode,
			decisionReason: request.decisionReason,
			decisionDetails: request.decisionDetails ?? null,
			reviewer: request.reviewerAdminId
				? { id: request.reviewerAdminId, email: reviewers.get(request.reviewerAdminId) ?? '' }
				: null,
			claimedAt: request.claimedAt?.toISOString() ?? null,
			claimedByMe: request.status === 'UNDER_REVIEW' && request.reviewerAdminId === admin.id,
			applicant: {
				userId: shop.ownerUserId,
				phoneMasked: maskPhone(shop.owner.phoneE164),
				fullName: shop.owner.fullName,
			},
			shop: shopView,
			districtName: shop.district.nameEn,
			cnicMasked: cnic ? maskCnic(cnic) : null,
			fullNameOnCnic: request.fullNameOnCnic,
			dateOfBirth: request.dateOfBirth?.toISOString().slice(0, 10) ?? null,
			payout: payout
				? {
						method: payout.method,
						accountTitle: payout.accountTitle,
						accountLast4: payout.accountLast4,
						bankName: payout.bankName,
					}
				: null,
			documents: docs.map((d) => ({
				id: d.id,
				docType: d.docType,
				fileId: d.fileId,
				fileStatus: d.file.status,
				capturedAt: (d.file.capturedAt ?? d.capturedAt)?.toISOString() ?? null,
				hasLocation: d.file.capturedLat !== null || d.capturedLat !== null,
				capturedLat: d.file.capturedLat ?? d.capturedLat,
				capturedLng: d.file.capturedLng ?? d.capturedLng,
			})),
			checks: {
				ageYears: request.dateOfBirth ? ageInYears(request.dateOfBirth) : null,
				cnicBanned: banned > 0,
				cnicUsedByOtherShops: usedElsewhere,
				shopPhotoDistanceMeters:
					photoLat !== null && photoLng !== null
						? Math.round(
								haversineMeters({ lat: photoLat, lng: photoLng }, { lat: shop.lat, lng: shop.lng }),
							)
						: null,
				shopPhotoInServiceArea: photoPlace ? photoPlace.inServiceArea : null,
				pinInServiceArea: pin.inServiceArea,
				payoutTitleMatchesCnicName:
					payout && request.fullNameOnCnic
						? searchKey(payout.accountTitle) === searchKey(request.fullNameOnCnic)
						: null,
			},
			history: history.map((h) => ({
				id: h.id,
				attempt: h.version,
				status: h.status,
				decidedAt: h.decidedAt?.toISOString() ?? null,
				decisionCode: h.decisionCode,
				decisionReason: h.decisionReason,
			})),
		};
	}

	/** Take the case. Your own claim refreshes; someone else's live claim → 409. */
	async claim(admin: AuthAdmin, id: string): Promise<AdminVerificationDetail> {
		const { request } = await this.load(admin, id);
		if (request.status === 'SUBMITTED') {
			verificationMachine.assert('SUBMITTED', 'UNDER_REVIEW', 'ADMIN');
		} else if (request.status !== 'UNDER_REVIEW') {
			throw AppError.conflict(
				'VERIFICATION_NOT_PENDING',
				'This application is not waiting for review.',
			);
		} else if (request.reviewerAdminId !== admin.id && !claimLapsed(request.claimedAt)) {
			throw AppError.conflict(
				'ALREADY_CLAIMED',
				'Another reviewer is working on this application.',
			);
		}
		const taken = await this.prisma.verificationRequest.updateMany({
			where: {
				id,
				status: request.status,
				reviewerAdminId: request.reviewerAdminId,
				claimedAt: request.claimedAt,
			},
			data: { status: 'UNDER_REVIEW', reviewerAdminId: admin.id, claimedAt: new Date() },
		});
		if (taken.count !== 1)
			throw AppError.conflict('ALREADY_CLAIMED', 'Another reviewer just took this application.');
		return this.detail(admin, id);
	}

	private async requireMyClaim(admin: AuthAdmin, id: string) {
		const loaded = await this.load(admin, id);
		if (loaded.request.status !== 'UNDER_REVIEW' || loaded.request.reviewerAdminId !== admin.id)
			throw AppError.conflict('CLAIM_REQUIRED', 'Claim this application before deciding.');
		return loaded;
	}

	async approve(admin: AuthAdmin, id: string, body: z.output<typeof approveVerificationBody>) {
		const { request, shop } = await this.requireMyClaim(admin, id);
		verificationMachine.assert('UNDER_REVIEW', 'APPROVED', 'ADMIN');
		await this.prisma.$transaction(async (tx) => {
			const fingerprint = request.cnicHmac as Uint8Array<ArrayBuffer>;
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(encode(${fingerprint}::bytea, 'hex')))`;
			await this.onboarding.assertCnicFree(tx, fingerprint, shop.id);
			await this.decide(tx, request.id, admin.id, {
				status: 'APPROVED',
				decisionDetails: { checklist: body.checklist, note: body.note ?? null },
			});
			// Approved shops take orders straight away, by the hours the owner sets (D-056).
			await tx.shop.update({ where: { id: shop.id }, data: { status: 'ACTIVE', isOpen: true } });
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: 'shop.verification.approved',
				payload: { shopId: shop.id, verificationId: request.id, userId: shop.ownerUserId },
			});
		});
		return this.detail(admin, id);
	}

	async reject(admin: AuthAdmin, id: string, body: z.output<typeof rejectVerificationBody>) {
		const { request, shop } = await this.requireMyClaim(admin, id);
		verificationMachine.assert('UNDER_REVIEW', 'REJECTED', 'ADMIN');
		await this.prisma.$transaction(async (tx) => {
			await this.decide(tx, request.id, admin.id, {
				status: 'REJECTED',
				decisionCode: body.reasonCode,
				decisionReason: body.reason,
			});
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: 'shop.verification.rejected',
				payload: {
					shopId: shop.id,
					verificationId: request.id,
					userId: shop.ownerUserId,
					reasonCode: body.reasonCode,
				},
			});
		});
		return this.detail(admin, id);
	}

	async needsInfo(admin: AuthAdmin, id: string, body: z.output<typeof needsInfoBody>) {
		const { request, shop } = await this.requireMyClaim(admin, id);
		verificationMachine.assert('UNDER_REVIEW', 'NEEDS_INFO', 'ADMIN');
		await this.prisma.$transaction(async (tx) => {
			await this.decide(tx, request.id, admin.id, {
				status: 'NEEDS_INFO',
				decisionReason: body.note ?? null,
				decisionDetails: { items: body.items },
			});
			await this.outbox.add(tx, {
				aggregateType: 'shop',
				aggregateId: shop.id,
				eventType: 'shop.verification.needs_info',
				payload: { shopId: shop.id, verificationId: request.id, userId: shop.ownerUserId },
			});
		});
		return this.detail(admin, id);
	}

	private async decide(
		tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
		id: string,
		adminId: string,
		data: {
			status: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO';
			decisionCode?: string;
			decisionReason?: string | null;
			decisionDetails?: object;
		},
	) {
		const moved = await tx.verificationRequest.updateMany({
			where: { id, status: 'UNDER_REVIEW', reviewerAdminId: adminId },
			data: { ...data, decidedAt: new Date() },
		});
		if (moved.count !== 1)
			throw AppError.conflict('VERIFICATION_CHANGED', 'This application changed. Please reload.');
	}

	/** Full CNIC for the reviewer; the POST itself is audit-logged. */
	async revealCnic(admin: AuthAdmin, id: string): Promise<{ cnic: string }> {
		const { request } = await this.load(admin, id);
		const cnic = this.onboarding.decryptCnic(request.cnicEnc);
		if (!cnic) throw AppError.notFound('CNIC_NOT_FOUND', 'No CNIC on this application.');
		return { cnic: formatCnic(cnic) };
	}

	/** Watermarked JPEG of one KYC photo; every view is audit-logged (kyc.document.view). */
	async documentImage(
		admin: AuthAdmin & { email?: string },
		id: string,
		documentId: string,
		meta: Meta,
	): Promise<Buffer> {
		const { request } = await this.load(admin, id);
		const doc = await this.prisma.verificationDocument.findFirst({
			where: { id: documentId, requestId: request.id },
			include: { file: true },
		});
		if (!doc || doc.file.status !== 'READY' || doc.file.bucket !== 'private')
			throw AppError.notFound('DOCUMENT_NOT_FOUND');
		const staff = await this.prisma.adminUser.findUniqueOrThrow({
			where: { id: admin.id },
			select: { email: true },
		});
		const original = await this.storage.get('private', doc.file.key);
		const image = await watermark(
			original,
			`QareebGo review · ${staff.email} · ${new Date().toISOString().slice(0, 16)}Z`,
		);
		await this.audit.record({
			actorType: 'ADMIN',
			actorId: admin.id,
			action: 'kyc.document.view',
			entityType: 'verification_document',
			entityId: doc.id,
			after: { verificationId: request.id, docType: doc.docType },
			ip: meta.ip ?? null,
			requestId: meta.requestId ?? null,
		});
		return image;
	}

	private async reviewerEmails(ids: (string | null)[]): Promise<Map<string, string>> {
		const unique = [...new Set(ids.filter((v): v is string => Boolean(v)))];
		if (!unique.length) return new Map();
		const rows = await this.prisma.adminUser.findMany({
			where: { id: { in: unique } },
			select: { id: true, email: true },
		});
		return new Map(rows.map((r) => [r.id, r.email]));
	}
}

const escapeXml = (text: string) =>
	text.replace(
		/[<>&'"]/g,
		(c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] as string,
	);

/** Repeats a faint diagonal text across the photo, so a leaked screenshot shows who viewed it. */
export async function watermark(input: Buffer, text: string): Promise<Buffer> {
	const base = sharp(input).rotate();
	const { width = 1000, height = 1000 } = await base.metadata();
	const size = Math.max(14, Math.round(Math.min(width, height) / 28));
	const rows = Array.from({ length: Math.ceil(height / (size * 5)) + 2 }, (_, i) => i);
	const label = escapeXml(text);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
		<g transform="rotate(-25 ${width / 2} ${height / 2})" fill="white" fill-opacity="0.35" stroke="black" stroke-opacity="0.25" stroke-width="0.6" font-family="sans-serif" font-size="${size}">
			${rows.map((r) => `<text x="${-width / 2}" y="${r * size * 5}">${`${label}     `.repeat(4)}</text>`).join('')}
		</g></svg>`;
	return base
		.composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
		.jpeg({ quality: 82 })
		.toBuffer();
}
