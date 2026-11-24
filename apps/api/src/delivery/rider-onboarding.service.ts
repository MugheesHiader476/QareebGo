/**
 * "Become a rider" (task 4.1; docs/plan/05 §4.2, 10 §3.4): vehicle → details & photos → CNIC →
 * licence → selfie → emergency contact → submit → the owner reviews in the admin panel (D-067).
 *
 *  - A driving licence is required for every vehicle (owner decision).
 *  - CNIC encrypted + HMAC (one CNIC = one rider account; banned CNICs refused), like shops.
 *  - Photos are KYC files in the private bucket; this service only links them.
 *  - Approval sets the NEW tier limits; the rider then goes online themselves.
 */
import { Injectable } from '@nestjs/common';
import {
	type MyRiderResponse,
	type MyVerificationView,
	RIDER_REQUIRED_DOCS,
	type RiderView,
	VERIFICATION_EDITABLE,
	type attachRiderDocumentBody,
	type createRiderBody,
	maskCnic,
	type updateRiderOnboardingBody,
	verificationMachine,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { requireAccountType } from '../auth/account-type.js';
import { AppError } from '../common/app-error.js';
import { encrypt } from '../common/crypto.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from '../events/outbox.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { GeoService } from '../geo/geo.service.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { ageInYears, OnboardingService } from '../shops/onboarding.service.js';

const MIN_AGE_YEARS = 18;

type RiderRow = NonNullable<Awaited<ReturnType<PrismaService['riderProfile']['findUnique']>>>;

@Injectable()
export class RiderOnboardingService {
	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly prisma: PrismaService,
		private readonly geo: GeoService,
		private readonly outbox: OutboxService,
		private readonly shops: OnboardingService,
	) {}

	private find(userId: string) {
		return this.prisma.riderProfile.findUnique({ where: { userId } });
	}

	async me(user: AuthUser): Promise<MyRiderResponse> {
		const rider = await this.find(user.id);
		if (!rider) return { rider: null, verification: null };
		const request = await this.latestRequest(this.prisma, rider.id);
		return {
			rider: await this.riderView(rider),
			verification: request ? await this.verificationView(request) : null,
		};
	}

	async create(user: AuthUser, body: z.output<typeof createRiderBody>): Promise<MyRiderResponse> {
		requireAccountType(user, 'RIDER');
		if (await this.find(user.id))
			throw AppError.conflict(
				'RIDER_EXISTS',
				'You already applied. Continue your application instead.',
			);
		const place = await this.geo.resolve(body.lat, body.lng);
		if (!place.inServiceArea || !place.district)
			throw AppError.unprocessable(
				'OUTSIDE_SERVICE_AREA',
				'QareebGo is not available at this location yet.',
			);
		const districtId = place.district.id;
		try {
			await this.prisma.$transaction(async (tx) => {
				const rider = await tx.riderProfile.create({
					data: { userId: user.id, districtId, vehicleClass: body.vehicleClass },
				});
				await tx.userRole.upsert({
					where: { userId_role: { userId: user.id, role: 'RIDER' } },
					create: { userId: user.id, role: 'RIDER' },
					update: {},
				});
				await tx.verificationRequest.create({
					data: {
						subjectType: 'RIDER',
						subjectId: rider.id,
						userId: user.id,
						status: 'DRAFT',
						version: 1,
					},
				});
			});
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				throw AppError.conflict(
					'RIDER_EXISTS',
					'You already applied. Continue your application instead.',
				);
			throw error;
		}
		return this.me(user);
	}

	async update(
		user: AuthUser,
		body: z.output<typeof updateRiderOnboardingBody>,
	): Promise<MyRiderResponse> {
		const { rider, request } = await this.editable(user);
		await this.prisma.$transaction(async (tx) => {
			await tx.riderProfile.update({
				where: { id: rider.id },
				data: {
					vehicleClass: body.vehicleClass,
					vehicleNumber: body.vehicleNumber,
					vehicleCapacityKg: body.vehicleCapacityKg,
					emergencyContactName: body.emergencyContactName,
					emergencyContact: body.emergencyContactPhone,
				},
			});
			if (body.cnic || body.fullNameOnCnic || body.dateOfBirth)
				await tx.verificationRequest.update({
					where: { id: request.id },
					data: {
						...(body.cnic
							? {
									cnicEnc: encrypt(this.env.DATA_ENCRYPTION_KEY, body.cnic),
									cnicHmac: this.shops.cnicHmac(body.cnic),
								}
							: {}),
						fullNameOnCnic: body.fullNameOnCnic,
						dateOfBirth: body.dateOfBirth ? new Date(`${body.dateOfBirth}T00:00:00Z`) : undefined,
					},
				});
		});
		return this.me(user);
	}

	async attachDocument(
		user: AuthUser,
		body: z.output<typeof attachRiderDocumentBody>,
	): Promise<MyRiderResponse> {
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
		return this.me(user);
	}

	async submit(user: AuthUser): Promise<MyRiderResponse> {
		const { rider, request } = await this.editable(user);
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
			throw AppError.unprocessable('UNDERAGE', 'Riders must be at least 18 years old.');
		const fingerprint = request.cnicHmac as Uint8Array<ArrayBuffer>;
		await this.prisma.$transaction(async (tx) => {
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(encode(${fingerprint}::bytea, 'hex')))`;
			await this.shops.assertCnicFree(tx, fingerprint, rider.id, 'RIDER');
			verificationMachine.assert(request.status, 'SUBMITTED', 'RIDER');
			const moved = await tx.verificationRequest.updateMany({
				where: { id: request.id, status: request.status },
				data: {
					status: 'SUBMITTED',
					submittedAt: new Date(),
					reviewerAdminId: null,
					claimedAt: null,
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
				aggregateType: 'rider',
				aggregateId: rider.id,
				eventType: 'rider.verification.submitted',
				payload: { riderId: rider.id, verificationId: request.id, attempt: request.version },
			});
		});
		return this.me(user);
	}

	async reapply(user: AuthUser): Promise<MyRiderResponse> {
		const rider = await this.find(user.id);
		if (!rider) throw AppError.notFound('RIDER_NOT_FOUND', 'You have not applied yet.');
		const request = await this.latestRequest(this.prisma, rider.id);
		if (!request || request.status !== 'REJECTED')
			throw AppError.conflict('NOT_REJECTED', 'Only a rejected application can be started again.');
		const allowedFrom = this.shops.reapplyAfter(request);
		if (allowedFrom && allowedFrom.getTime() > Date.now())
			throw AppError.conflict('REAPPLY_TOO_SOON', 'You can apply again later.', {
				reapplyAfter: allowedFrom.toISOString(),
			});
		verificationMachine.assert('REJECTED', 'DRAFT', 'RIDER');
		await this.prisma.verificationRequest.create({
			data: {
				subjectType: 'RIDER',
				subjectId: rider.id,
				userId: user.id,
				status: 'DRAFT',
				version: request.version + 1,
				cnicEnc: request.cnicEnc,
				cnicHmac: request.cnicHmac,
				fullNameOnCnic: request.fullNameOnCnic,
				dateOfBirth: request.dateOfBirth,
			},
		});
		return this.me(user);
	}

	// ───────────────────────────── helpers ─────────────────────────────

	private async editable(user: AuthUser) {
		const rider = await this.find(user.id);
		if (!rider) throw AppError.notFound('RIDER_NOT_FOUND', 'You have not applied yet.');
		const request = await this.latestRequest(this.prisma, rider.id);
		if (!request || !VERIFICATION_EDITABLE.includes(request.status))
			throw AppError.conflict(
				'VERIFICATION_LOCKED',
				'Your application is being reviewed and cannot be changed now.',
			);
		return { rider, request };
	}

	latestRequest(db: Db, riderId: string) {
		return db.verificationRequest.findFirst({
			where: { subjectType: 'RIDER', subjectId: riderId },
			orderBy: { version: 'desc' },
		});
	}

	async riderView(rider: RiderRow): Promise<RiderView> {
		const recentStrikes = await this.prisma.riderStrike.count({
			where: { riderId: rider.id, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
		});
		return {
			id: rider.id,
			districtId: rider.districtId,
			vehicleClass: rider.vehicleClass,
			vehicleNumber: rider.vehicleNumber,
			vehicleCapacityKg: rider.vehicleCapacityKg,
			status: rider.status,
			availability: rider.availability,
			trustTier: rider.trustTier,
			maxParcelValuePaisa: Number(rider.maxParcelValuePaisa),
			cashLimitPaisa: Number(rider.cashLimitPaisa),
			cashInHandPaisa: Number(rider.cashInHandPaisa),
			ratingAvg: Number(rider.ratingAvg),
			ratingCount: rider.ratingCount,
			completedCount: rider.completedCount,
			recentStrikes,
			emergencyContactName: rider.emergencyContactName,
			emergencyContactPhone: rider.emergencyContact,
		};
	}

	async verificationView(
		request: NonNullable<Awaited<ReturnType<RiderOnboardingService['latestRequest']>>>,
	): Promise<MyVerificationView> {
		const [docs, rider] = await Promise.all([
			this.prisma.verificationDocument.findMany({
				where: { requestId: request.id },
				include: { file: { select: { status: true, capturedLat: true, capturedAt: true } } },
			}),
			this.prisma.riderProfile.findUniqueOrThrow({ where: { id: request.subjectId } }),
		]);
		const cnic = this.shops.decryptCnic(request.cnicEnc);
		const missing: string[] = [];
		if (!rider.vehicleNumber) missing.push('vehicleNumber');
		if (!cnic) missing.push('cnic');
		if (!request.fullNameOnCnic) missing.push('fullNameOnCnic');
		if (!request.dateOfBirth) missing.push('dateOfBirth');
		if (!rider.emergencyContact || !rider.emergencyContactName) missing.push('emergencyContact');
		for (const type of RIDER_REQUIRED_DOCS) {
			const doc = docs.find((d) => d.docType === type);
			if (!doc || doc.file.status === 'REJECTED') missing.push(`photo:${type}`);
			else if (doc.file.status !== 'READY') missing.push(`photoProcessing:${type}`);
		}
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
			reapplyAfter: this.shops.reapplyAfter(request)?.toISOString() ?? null,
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
			payout: null,
			missing,
		};
	}
}
