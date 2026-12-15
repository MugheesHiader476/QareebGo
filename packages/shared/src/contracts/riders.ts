/**
 * Riders & deliveries (M4; docs/plan/05 §4.2, 06 Rider, 08 §2–6, 10 §3.4, 11 Riders).
 *
 * Payment (owner decision D-067): the buyer pays the shop directly (cash, Easypaisa …) as they
 * agree. A rider collects cash ONLY when the shop asks for it on that job (`cashToCollectPaisa`).
 */
import { z } from 'zod';
import { DeliveryStatus, SizeClass, TrustTier, VehicleClass } from '../enums';
import { STRIKE_REASONS } from '../dispatch/dispatch';
import {
	cnicSchema,
	paginatedSchema,
	paginationQuerySchema,
	pkMobileSchema,
} from '../schemas/common';
import { myVerificationView } from './shops';

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const paisa = z.number().int().min(0).max(100_000_000);
const point = z.object({ lat, lng });

// ───────────────────────────── onboarding ─────────────────────────────

/** Photos every rider sends. A driving licence is required for every vehicle (D-067). */
export const RIDER_REQUIRED_DOCS = [
	'CNIC_FRONT',
	'CNIC_BACK',
	'SELFIE_WITH_CNIC',
	'DRIVING_LICENSE',
	'VEHICLE_REGISTRATION',
	'VEHICLE_PHOTO',
] as const;
export const RiderDocType = z.enum(RIDER_REQUIRED_DOCS);
export type RiderDocType = z.infer<typeof RiderDocType>;

const vehicleNumber = z
	.string()
	.trim()
	.toUpperCase()
	.regex(/^[A-Z0-9][A-Z0-9 -]{2,14}$/, 'Write the number plate like LEB-1234');

/** Step 1 of "Become a rider": vehicle + where you work (sets the district). */
export const createRiderBody = z
	.object({
		vehicleClass: VehicleClass.schema,
		lat,
		lng,
	})
	.strict();
export type CreateRiderBody = z.input<typeof createRiderBody>;

export const updateRiderOnboardingBody = z
	.object({
		vehicleClass: VehicleClass.schema.optional(),
		vehicleNumber: vehicleNumber.optional(),
		vehicleCapacityKg: z.number().int().min(1).max(5000).optional(),
		cnic: cnicSchema.optional(),
		fullNameOnCnic: z.string().trim().min(3).max(80).optional(),
		dateOfBirth: z.iso.date().optional(),
		emergencyContactName: z.string().trim().min(2).max(60).optional(),
		emergencyContactPhone: pkMobileSchema.optional(),
	})
	.strict()
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateRiderOnboardingBody = z.input<typeof updateRiderOnboardingBody>;

export const attachRiderDocumentBody = z
	.object({
		docType: RiderDocType,
		fileId: z.uuid(),
		capturedLat: lat.optional(),
		capturedLng: lng.optional(),
		capturedAt: z.iso.datetime().optional(),
	})
	.strict()
	.refine((v) => (v.capturedLat === undefined) === (v.capturedLng === undefined), {
		message: 'Send capturedLat and capturedLng together',
		path: ['capturedLat'],
	});
export type AttachRiderDocumentBody = z.input<typeof attachRiderDocumentBody>;

export const riderView = z.object({
	id: z.uuid(),
	districtId: z.uuid(),
	vehicleClass: VehicleClass.schema,
	vehicleNumber: z.string().nullable(),
	vehicleCapacityKg: z.number().int().nullable(),
	status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED']),
	availability: z.enum(['OFFLINE', 'ONLINE', 'ON_JOB']),
	trustTier: TrustTier.schema,
	maxParcelValuePaisa: z.number().int(),
	cashLimitPaisa: z.number().int(),
	cashInHandPaisa: z.number().int(),
	ratingAvg: z.number(),
	ratingCount: z.number().int(),
	completedCount: z.number().int(),
	/** Strikes in the last 7 days (3 suspends). */
	recentStrikes: z.number().int(),
	emergencyContactName: z.string().nullable(),
	emergencyContactPhone: z.string().nullable(),
});
export type RiderView = z.infer<typeof riderView>;

export const myRiderResponse = z.object({
	rider: riderView.nullable(),
	/** Same shape as the shop application (payout is always null for riders). */
	verification: myVerificationView.nullable(),
});
export type MyRiderResponse = z.infer<typeof myRiderResponse>;

// ───────────────────────────── going online & location ─────────────────────────────

export const availabilityBody = z.object({ online: z.boolean() }).strict();
export type AvailabilityBody = z.input<typeof availabilityBody>;

export const locationBody = z
	.object({
		points: z
			.array(
				z.object({
					lat,
					lng,
					accuracyM: z.number().min(0).max(10_000).optional(),
					speedMps: z.number().min(0).max(100).optional(),
					at: z.iso.datetime(),
				}),
			)
			.min(1)
			.max(500),
	})
	.strict();
export type LocationBody = z.input<typeof locationBody>;
export const locationResponse = z.object({ accepted: z.number().int() });

// ───────────────────────────── offers & jobs (rider side) ─────────────────────────────

export const riderOfferView = z.object({
	deliveryId: z.uuid(),
	orderNo: z.string(),
	pickup: z.object({
		name: z.string(),
		areaName: z.string().nullable(),
		distanceM: z.number().int(),
	}),
	/** Only the area until the rider accepts — the exact pin comes with the job. */
	drop: z.object({ areaName: z.string().nullable(), distanceM: z.number().int() }),
	vehicleClass: VehicleClass.schema,
	sizeClass: SizeClass.schema,
	packagesCount: z.number().int(),
	estWeightKg: z.number().nullable(),
	isFragile: z.boolean(),
	riderFeePaisa: z.number().int(),
	cashToCollectPaisa: z.number().int(),
	expiresAt: z.iso.datetime(),
});
export type RiderOfferView = z.infer<typeof riderOfferView>;
export const riderOffersResponse = z.object({ items: z.array(riderOfferView) });

/** What the rider may press now on the active job. */
export const RIDER_JOB_ACTIONS = [
	'arrived_pickup',
	'pickup',
	'drop',
	'arrived_drop',
	'deliver',
	'fail',
	'returned',
] as const;

export const riderJobView = z.object({
	deliveryId: z.uuid(),
	orderId: z.uuid(),
	orderNo: z.string(),
	status: DeliveryStatus.schema,
	shop: z.object({
		name: z.string(),
		phone: z.string().nullable(),
		landmarkText: z.string().nullable(),
		lat: z.number(),
		lng: z.number(),
	}),
	/** Buyer's first name, phone and exact pin: only while the job is active. */
	buyer: z.object({
		firstName: z.string(),
		phone: z.string().nullable(),
		addressText: z.string(),
		lat: z.number(),
		lng: z.number(),
	}),
	items: z.array(z.object({ name: z.string(), quantity: z.number().int() })),
	vehicleClass: VehicleClass.schema,
	sizeClass: SizeClass.schema,
	packagesCount: z.number().int(),
	isFragile: z.boolean(),
	declaredValuePaisa: z.number().int(),
	riderFeePaisa: z.number().int(),
	cashToCollectPaisa: z.number().int(),
	distanceM: z.number().int(),
	assignedAt: z.iso.datetime().nullable(),
	arrivedDropAt: z.iso.datetime().nullable(),
	/** Calls the rider logged to the buyer (2 needed before "buyer not available"). */
	buyerCallCount: z.number().int(),
	/** When "buyer not available" becomes possible (10 min after arriving + 2 calls). */
	canFailAfter: z.iso.datetime().nullable(),
	actions: z.array(z.enum(RIDER_JOB_ACTIONS)),
});
export type RiderJobView = z.infer<typeof riderJobView>;
export const activeJobResponse = z.object({ job: riderJobView.nullable() });

export const riderJobHistoryItem = z.object({
	deliveryId: z.uuid(),
	orderNo: z.string(),
	status: DeliveryStatus.schema,
	shopName: z.string(),
	riderFeePaisa: z.number().int(),
	cashCollectedPaisa: z.number().int().nullable(),
	distanceM: z.number().int(),
	at: z.iso.datetime(),
});
export const riderJobHistoryPage = paginatedSchema(riderJobHistoryItem);
export const riderJobsQuery = paginationQuerySchema.strict();

export const riderEarningsView = z.object({
	today: z.object({ jobs: z.number().int(), feesPaisa: z.number().int() }),
	week: z.object({ jobs: z.number().int(), feesPaisa: z.number().int() }),
	total: z.object({ jobs: z.number().int(), feesPaisa: z.number().int() }),
	cashInHandPaisa: z.number().int(),
	cashLimitPaisa: z.number().int(),
});
export type RiderEarningsView = z.infer<typeof riderEarningsView>;

const code4 = z.string().regex(/^\d{4}$/, 'The code has 4 digits');

export const declineBody = z
	.object({ reasonCode: z.enum(['TOO_FAR', 'TOO_HEAVY', 'BUSY', 'LOW_FEE', 'OTHER']).optional() })
	.strict();
export const arrivedBody = point.strict();
export const pickupBody = z.object({ code: code4, photoFileId: z.uuid(), lat, lng }).strict();
export const deliverBody = z
	.object({ code: code4, photoFileId: z.uuid(), cashCollectedPaisa: paisa.default(0), lat, lng })
	.strict();
export type DeliverBody = z.input<typeof deliverBody>;
export const DELIVERY_FAIL_REASONS = [
	'BUYER_UNREACHABLE',
	'BUYER_REFUSED',
	'WRONG_ADDRESS',
	'ACCIDENT',
	'PARCEL_DAMAGED',
	'OTHER',
] as const;
export const riderFailBody = z
	.object({
		reasonCode: z.enum(DELIVERY_FAIL_REASONS),
		note: z.string().trim().max(300).optional(),
		photoFileId: z.uuid().optional(),
		lat: lat.optional(),
		lng: lng.optional(),
	})
	.strict();
export const DROP_JOB_REASONS = [
	'VEHICLE_PROBLEM',
	'EMERGENCY',
	'SHOP_NOT_READY',
	'OTHER',
] as const;
export const dropJobBody = z.object({ reasonCode: z.enum(DROP_JOB_REASONS) }).strict();
export const returnedBody = z.object({ code: code4, lat, lng }).strict();
export const callLogBody = z.object({ callee: z.enum(['BUYER', 'SHOP']) }).strict();

// ───────────────────────────── shop side ─────────────────────────────

export const requestRiderBody = z
	.object({
		packagesCount: z.number().int().min(1).max(20).default(1),
		sizeClass: SizeClass.schema,
		estWeightKg: z.number().min(0).max(5000).optional(),
		isFragile: z.boolean().default(false),
		/** Upgrade only (a bigger vehicle than the order needs); the shop pays the difference. */
		vehicleClass: VehicleClass.schema.optional(),
		/** Defaults to the items' value. Riders above their tier limit are not offered the job. */
		declaredValuePaisa: paisa.optional(),
		/** Extra the shop adds to attract a rider faster. */
		bumpPaisa: paisa.max(500_000).default(0),
		/** Cash the rider collects from the buyer; 0 = the buyer pays the shop directly (D-067). */
		cashToCollectPaisa: paisa.default(0),
	})
	.strict();
export type RequestRiderBody = z.input<typeof requestRiderBody>;
export const retryDispatchBody = z.object({ bumpPaisa: paisa.max(500_000).default(0) }).strict();

export const riderCard = z.object({
	name: z.string(),
	phone: z.string().nullable(),
	vehicleClass: VehicleClass.schema,
	vehicleNumber: z.string().nullable(),
	ratingAvg: z.number(),
	ratingCount: z.number().int(),
	verified: z.literal(true),
});
export type RiderCard = z.infer<typeof riderCard>;

export const riderLocationView = z.object({
	lat: z.number(),
	lng: z.number(),
	at: z.iso.datetime(),
});
export type RiderLocationView = z.infer<typeof riderLocationView>;

export const shopDeliveryView = z.object({
	id: z.uuid(),
	status: DeliveryStatus.schema,
	vehicleClass: VehicleClass.schema,
	riderFeePaisa: z.number().int(),
	bumpPaisa: z.number().int(),
	cashToCollectPaisa: z.number().int(),
	/** Cash job delivered: the rider still has to bring it back (false once the shop confirmed). */
	cashToReturn: z.boolean(),
	searchingSince: z.iso.datetime().nullable(),
	wave: z.number().int(),
	rider: riderCard.nullable(),
	/** Show this to the rider at pickup (ASSIGNED / AT_PICKUP only). */
	pickupCode: z.string().nullable(),
	/** Give this to the rider when the parcel comes back (FAILED / RETURNING only). */
	returnCode: z.string().nullable(),
	riderLocation: riderLocationView.nullable(),
	shopPoint: point,
	dropPoint: point,
	failureReason: z.string().nullable(),
	/** Search again / give up — after NO_RIDER_FOUND (retry) or while searching (cancel). */
	canRetry: z.boolean(),
	canCancel: z.boolean(),
});
export type ShopDeliveryView = z.infer<typeof shopDeliveryView>;

/** Buyer's view of the rider: only once a rider is assigned; the map only after pickup. */
export const buyerDeliveryView = z.object({
	status: DeliveryStatus.schema,
	rider: riderCard.nullable(),
	riderLocation: riderLocationView.nullable(),
	shopPoint: point.nullable(),
	dropPoint: point.nullable(),
});
export type BuyerDeliveryView = z.infer<typeof buyerDeliveryView>;

// ───────────────────────────── admin ─────────────────────────────

export const adminRiderQuery = paginationQuerySchema
	.extend({
		status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED']).optional(),
		availability: z.enum(['OFFLINE', 'ONLINE', 'ON_JOB']).optional(),
		districtId: z.uuid().optional(),
	})
	.strict();

export const adminRiderItem = z.object({
	id: z.uuid(),
	name: z.string().nullable(),
	phoneMasked: z.string(),
	districtName: z.string(),
	vehicleClass: VehicleClass.schema,
	vehicleNumber: z.string().nullable(),
	status: z.string(),
	availability: z.string(),
	trustTier: TrustTier.schema,
	completedCount: z.number().int(),
	ratingAvg: z.number(),
	cashInHandPaisa: z.number().int(),
	lastLocation: riderLocationView.nullable(),
});
export const adminRiderPage = paginatedSchema(adminRiderItem);

export const adminRiderDetail = adminRiderItem.extend({
	userId: z.uuid(),
	maxParcelValuePaisa: z.number().int(),
	cashLimitPaisa: z.number().int(),
	ratingCount: z.number().int(),
	declineCount: z.number().int(),
	offersCount: z.number().int(),
	strikes: z.array(
		z.object({ reason: z.string(), at: z.iso.datetime(), deliveryId: z.uuid().nullable() }),
	),
	recentJobs: z.array(riderJobHistoryItem),
});
export type AdminRiderDetail = z.infer<typeof adminRiderDetail>;

export const adminRiderUpdateBody = z
	.object({
		status: z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']).optional(),
		trustTier: TrustTier.schema.optional(),
		reason: z.string().trim().min(3).max(300),
	})
	.strict()
	.refine((v) => v.status !== undefined || v.trustTier !== undefined, 'Nothing to update');
export const adminStrikeBody = z
	.object({ reason: z.enum(STRIKE_REASONS), note: z.string().trim().max(300).optional() })
	.strict();

export const riderMapPoint = z.object({
	riderId: z.uuid(),
	name: z.string().nullable(),
	availability: z.string(),
	vehicleClass: VehicleClass.schema,
	lat: z.number(),
	lng: z.number(),
	at: z.iso.datetime(),
});
export const riderMapResponse = z.object({ items: z.array(riderMapPoint) });

export const adminAssignBody = z
	.object({ riderId: z.uuid(), reason: z.string().trim().min(3).max(300) })
	.strict();
export const adminRedispatchBody = z
	.object({ reason: z.string().trim().min(3).max(300), bumpPaisa: paisa.max(500_000).default(0) })
	.strict();

export const adminDeliveryView = z.object({
	id: z.uuid(),
	status: DeliveryStatus.schema,
	vehicleClass: VehicleClass.schema,
	sizeClass: SizeClass.schema,
	declaredValuePaisa: z.number().int(),
	riderFeePaisa: z.number().int(),
	platformCutPaisa: z.number().int(),
	bumpPaisa: z.number().int(),
	cashToCollectPaisa: z.number().int(),
	cashCollectedPaisa: z.number().int().nullable(),
	/** When the rider gave the collected cash back to the shop (shop or staff confirmed), else null. */
	cashHandedOverAt: z.iso.datetime().nullable(),
	wave: z.number().int(),
	searchingSince: z.iso.datetime().nullable(),
	pickup: point,
	drop: point,
	rider: z
		.object({ id: z.uuid(), name: z.string().nullable(), phoneMasked: z.string() })
		.nullable(),
	failureReason: z.string().nullable(),
	offers: z.array(
		z.object({
			riderId: z.uuid(),
			riderName: z.string().nullable(),
			wave: z.number().int(),
			distanceM: z.number().int(),
			response: z.string(),
			sentAt: z.iso.datetime(),
			respondedAt: z.iso.datetime().nullable(),
		}),
	),
	proofs: z.array(
		z.object({
			kind: z.string(),
			fileId: z.uuid(),
			lat: z.number().nullable(),
			lng: z.number().nullable(),
			at: z.iso.datetime(),
		}),
	),
	calls: z.array(z.object({ from: z.string(), to: z.string(), at: z.iso.datetime() })),
	trail: z.array(riderLocationView),
	canAssign: z.boolean(),
	canRedispatch: z.boolean(),
	/** Every status change of this job, oldest first — permanent (D-112, D-116). */
	history: z.array(
		z.object({
			from: DeliveryStatus.schema.nullable(),
			to: DeliveryStatus.schema,
			actor: z.string(),
			/** Rider on the job after the change, and before it (who accepted, dropped, failed…). */
			riderName: z.string().nullable(),
			previousRiderName: z.string().nullable(),
			reason: z.string().nullable(),
			at: z.iso.datetime(),
		}),
	),
});
export type AdminDeliveryView = z.infer<typeof adminDeliveryView>;

// ───────────────────────────── admin: delivery fee rules (task 4.4) ─────────────────────────────

export const feeRuleView = z.object({
	id: z.uuid(),
	districtId: z.uuid(),
	vehicleClass: VehicleClass.schema,
	basePaisa: z.number().int(),
	perKmPaisa: z.number().int(),
	minPaisa: z.number().int(),
	freeKm: z.number(),
	platformCutBps: z.number().int(),
	nightSurchargeBps: z.number().int(),
	validFrom: z.iso.datetime(),
});
export type FeeRuleView = z.infer<typeof feeRuleView>;
export const feeRulesResponse = z.object({
	items: z.array(feeRuleView),
	/** Vehicles with no rule of their own use these plan defaults. */
	defaults: z.array(feeRuleView.omit({ id: true, districtId: true, validFrom: true })),
});
export const feeRulesQuery = z.object({ districtId: z.uuid() }).strict();
export const saveFeeRuleBody = z
	.object({
		districtId: z.uuid(),
		vehicleClass: VehicleClass.schema,
		basePaisa: paisa,
		perKmPaisa: paisa,
		minPaisa: paisa,
		freeKm: z.number().min(0).max(50),
		platformCutBps: z.number().int().min(0).max(5000),
		nightSurchargeBps: z.number().int().min(0).max(10_000),
	})
	.strict();
export type SaveFeeRuleBody = z.input<typeof saveFeeRuleBody>;
export const feePreviewBody = saveFeeRuleBody
	.omit({ districtId: true })
	.extend({ distanceKm: z.number().min(0).max(200), night: z.boolean().default(false) })
	.strict();
export const feePreviewResponse = z.object({
	feePaisa: z.number().int(),
	platformCutPaisa: z.number().int(),
	riderFeePaisa: z.number().int(),
	roadKm: z.number(),
});
