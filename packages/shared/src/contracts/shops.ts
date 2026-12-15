/**
 * Shop onboarding & verification (KYC) contracts (docs/plan/05 §4.1, 06 §2 Shop onboarding,
 * 10 §3.3 "Open your shop", 11 Verification).
 */
import { z } from 'zod';
import {
	PayoutMethod,
	ShopDeliveryMode,
	ShopStatus,
	SuspensionSource,
	UserStatus,
	VerificationStatus,
} from '../enums';
import {
	cnicSchema,
	paginatedSchema,
	paginationQuerySchema,
	pkMobileSchema,
} from '../schemas/common';

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const SHOP_TYPES = [
	'GROCERY',
	'GENERAL_STORE',
	'FRUIT_VEGETABLE',
	'BAKERY',
	'MOBILE_ELECTRONICS',
	'APPLIANCES',
	'CLOTHING_SHOES',
	'COSMETICS',
	'HARDWARE',
	'AGRICULTURE',
	'FURNITURE',
	'STATIONERY',
	'BIKE_AUTO',
	'MEDICAL',
	'OTHER',
] as const;
export const ShopType = z.enum(SHOP_TYPES);
export type ShopType = z.infer<typeof ShopType>;

/** Photos the owner must send (docs/plan/05 §4.1). */
export const SHOP_REQUIRED_DOCS = [
	'CNIC_FRONT',
	'CNIC_BACK',
	'SELFIE_WITH_CNIC',
	'SHOP_FRONT',
] as const;
export const ShopDocType = z.enum(SHOP_REQUIRED_DOCS);
export type ShopDocType = z.infer<typeof ShopDocType>;

const shopName = z.string().trim().min(2, 'Shop name is too short').max(80);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 09:30');

export const shopHoursSchema = z
	.array(
		z
			.object({
				weekday: z.number().int().min(0).max(6),
				opensAt: hhmm.nullable(),
				closesAt: hhmm.nullable(),
				closed: z.boolean().default(false),
			})
			.strict()
			.refine((h) => h.closed || (h.opensAt !== null && h.closesAt !== null), {
				message: 'Give opening and closing times, or mark the day closed',
			}),
	)
	.max(7)
	.refine((days) => new Set(days.map((d) => d.weekday)).size === days.length, 'Each day once');

/** Payout details. The number is a mobile number for wallets, an IBAN/account number for banks. */
export const payoutInput = z
	.object({
		method: PayoutMethod.schema,
		accountTitle: z.string().trim().min(3).max(80),
		accountNumber: z.string().trim().max(34).optional(),
		bankName: z.string().trim().max(60).optional(),
	})
	.strict()
	.superRefine((p, ctx) => {
		if (p.method === 'OFFICE') return;
		const n = (p.accountNumber ?? '').replace(/[\s-]/g, '').toUpperCase();
		const ok =
			p.method === 'BANK'
				? /^PK\d{2}[A-Z]{4}\d{16}$/.test(n) || /^\d{8,20}$/.test(n)
				: pkMobileSchema.safeParse(n).success;
		if (!ok)
			ctx.addIssue({
				code: 'custom',
				path: ['accountNumber'],
				message:
					p.method === 'BANK'
						? 'Enter the IBAN (PK… 24 characters) or account number'
						: 'Enter the mobile number of the wallet, like 0300 1234567',
			});
		if (p.method === 'BANK' && !p.bankName)
			ctx.addIssue({ code: 'custom', path: ['bankName'], message: 'Enter the bank name' });
	});
export type PayoutInput = z.input<typeof payoutInput>;

/** Step 1 + 2 of the wizard: what the shop is and where it is (GPS taken at the shop). */
export const createShopBody = z
	.object({
		name: shopName,
		nameUr: z.string().trim().max(80).optional(),
		shopType: ShopType,
		phonePublic: pkMobileSchema.optional(),
		landmarkText: z.string().trim().min(3).max(200),
		addressText: z.string().trim().max(200).optional(),
		lat,
		lng,
	})
	.strict();
export type CreateShopBody = z.input<typeof createShopBody>;

/** Later steps; only while the application is DRAFT or NEEDS_INFO. */
export const updateOnboardingBody = z
	.object({
		name: shopName.optional(),
		nameUr: z.string().trim().max(80).nullable().optional(),
		shopType: ShopType.optional(),
		phonePublic: pkMobileSchema.nullable().optional(),
		landmarkText: z.string().trim().min(3).max(200).optional(),
		addressText: z.string().trim().max(200).nullable().optional(),
		lat: lat.optional(),
		lng: lng.optional(),
		hours: shopHoursSchema.optional(),
		cnic: cnicSchema.optional(),
		fullNameOnCnic: z.string().trim().min(3).max(80).optional(),
		/** YYYY-MM-DD as on the CNIC. */
		dateOfBirth: z.iso.date().optional(),
		payout: payoutInput.optional(),
	})
	.strict()
	.refine((v) => (v.lat === undefined) === (v.lng === undefined), {
		message: 'Send lat and lng together',
		path: ['lat'],
	})
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateOnboardingBody = z.input<typeof updateOnboardingBody>;

/** Attach (or replace) one KYC photo uploaded with purpose KYC. */
export const attachDocumentBody = z
	.object({
		docType: ShopDocType,
		fileId: z.uuid(),
		/** Phone GPS at the moment the photo was taken (the server prefers the photo's own GPS). */
		capturedLat: lat.optional(),
		capturedLng: lng.optional(),
		capturedAt: z.iso.datetime().optional(),
	})
	.strict()
	.refine((v) => (v.capturedLat === undefined) === (v.capturedLng === undefined), {
		message: 'Send capturedLat and capturedLng together',
		path: ['capturedLat'],
	});
export type AttachDocumentBody = z.input<typeof attachDocumentBody>;

/** Most days a holiday may run (D-098). */
export const HOLIDAY_MAX_DAYS = 60;
const DAY_MS = 86_400_000;

export const shopHolidayInput = z
	.object({
		/** First closed day, YYYY-MM-DD in Pakistan time. */
		from: z.iso.date(),
		/** Last closed day (inclusive). */
		to: z.iso.date(),
		/** Shown to buyers, e.g. "Closed for Eid". */
		note: z.string().trim().max(120).nullable().optional(),
	})
	.strict()
	.refine((h) => h.from <= h.to, {
		message: 'The last day must be on or after the first day',
		path: ['to'],
	})
	.refine((h) => (Date.parse(h.to) - Date.parse(h.from)) / DAY_MS < HOLIDAY_MAX_DAYS, {
		message: `A holiday can be at most ${HOLIDAY_MAX_DAYS} days`,
		path: ['to'],
	});

export const shopHolidayView = z.object({
	from: z.iso.date(),
	to: z.iso.date(),
	note: z.string().nullable(),
});
export type ShopHolidayView = z.infer<typeof shopHolidayView>;

export const shopView = z.object({
	id: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	shopType: z.string().nullable(),
	phonePublic: z.string().nullable(),
	landmarkText: z.string().nullable(),
	addressText: z.string().nullable(),
	lat: z.number(),
	lng: z.number(),
	districtId: z.uuid(),
	status: ShopStatus.schema,
	/** Owner's switch: false = orders paused. */
	isOpen: z.boolean(),
	/** Takes orders right now (inside working hours and not paused) — D-056. */
	isOpenNow: z.boolean(),
	deliveryMode: ShopDeliveryMode.schema,
	minOrderPaisa: z.number().int(),
	maxDeliveryKm: z.number().int(),
	/** Holiday not over yet (running or still to come), else null — D-098. */
	holiday: shopHolidayView.nullable(),
	/** New orders are accepted straight away (D-095). */
	autoAccept: z.boolean(),
	/** Whether the switch may be turned on, and the shop's progress towards it. */
	autoAcceptCheck: z.object({
		allowed: z.boolean(),
		deliveredCount: z.number().int(),
		/** Last 30 days, basis points; null = no decided orders yet. */
		acceptanceRateBps: z.number().int().nullable(),
		minDelivered: z.number().int(),
		minAcceptanceBps: z.number().int(),
		/** Staff switched it off: the owner may switch it on again after this time (D-095). */
		staffBlockedUntil: z.iso.datetime().nullable(),
	}),
	hours: z.array(
		z.object({
			weekday: z.number().int(),
			opensAt: z.string().nullable(),
			closesAt: z.string().nullable(),
			closed: z.boolean(),
		}),
	),
});
export type ShopView = z.infer<typeof shopView>;

export const verificationDocumentView = z.object({
	docType: z.string(),
	fileId: z.uuid(),
	fileStatus: z.enum(['PENDING_UPLOAD', 'READY', 'REJECTED']),
	capturedAt: z.iso.datetime().nullable(),
	hasLocation: z.boolean(),
});

export const payoutView = z.object({
	method: PayoutMethod.schema,
	accountTitle: z.string(),
	/** Only the last 4 digits are ever shown. */
	accountLast4: z.string(),
	bankName: z.string().nullable(),
});

export const myVerificationView = z.object({
	id: z.uuid(),
	status: VerificationStatus.schema,
	attempt: z.number().int(),
	submittedAt: z.iso.datetime().nullable(),
	decidedAt: z.iso.datetime().nullable(),
	/** Rejection reason code, or null. */
	decisionCode: z.string().nullable(),
	/** Text from the reviewer (rejection reason or what to fix). */
	decisionReason: z.string().nullable(),
	/** NEEDS_INFO: the items to fix. */
	needsInfoItems: z.array(z.string()),
	/** REJECTED: from when a new application is allowed. */
	reapplyAfter: z.iso.datetime().nullable(),
	cnicMasked: z.string().nullable(),
	fullNameOnCnic: z.string().nullable(),
	dateOfBirth: z.iso.date().nullable(),
	documents: z.array(verificationDocumentView),
	payout: payoutView.nullable(),
	/** What is still missing before it can be submitted (empty = ready). */
	missing: z.array(z.string()),
});
export type MyVerificationView = z.infer<typeof myVerificationView>;

export const myShopResponse = z.object({
	shop: shopView.nullable(),
	verification: myVerificationView.nullable(),
});
export type MyShopResponse = z.infer<typeof myShopResponse>;

// ───────────────────────────── admin: verification queue ─────────────────────────────

export const REJECT_REASONS = [
	'CNIC_UNCLEAR',
	'CNIC_MISMATCH',
	'UNDERAGE',
	'SELFIE_MISMATCH',
	'SHOP_NOT_FOUND_AT_LOCATION',
	'OUTSIDE_SERVICE_AREA',
	'DUPLICATE_OR_BANNED',
	'PROHIBITED_BUSINESS',
	'LICENCE_INVALID',
	'VEHICLE_MISMATCH',
	'OTHER',
] as const;
export const RejectReason = z.enum(REJECT_REASONS);

/** Everything the reviewer must tick before approving (docs/plan/05 §4.1 admin checklist). */
export const APPROVAL_CHECKLIST = [
	'cnicClear',
	'cnicMatchesTyped',
	'adult',
	'selfieMatchesCnic',
	'shopPhotoAtPin',
	'signboardMatches',
	'notDuplicateOrBanned',
] as const;
export const ApprovalCheck = z.enum(APPROVAL_CHECKLIST);

/** Rider applications (docs/plan/05 §4.2): a driving licence is required for every vehicle (D-067). */
export const RIDER_APPROVAL_CHECKLIST = [
	'cnicClear',
	'cnicMatchesTyped',
	'adult',
	'selfieMatchesCnic',
	'licenceValid',
	'vehicleMatchesRegistration',
	'plateReadable',
	'emergencyContactCalled',
	'notDuplicateOrBanned',
] as const;
export const RiderApprovalCheck = z.enum(RIDER_APPROVAL_CHECKLIST);

export const VERIFICATION_SUBJECTS = ['SHOP', 'RIDER'] as const;
export const checklistFor = (subject: (typeof VERIFICATION_SUBJECTS)[number]): readonly string[] =>
	subject === 'RIDER' ? RIDER_APPROVAL_CHECKLIST : APPROVAL_CHECKLIST;

export const verificationQueueQuery = paginationQuerySchema
	.extend({
		status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFO', 'APPROVED', 'REJECTED']).optional(),
		districtId: z.uuid().optional(),
		subject: z.enum(VERIFICATION_SUBJECTS).default('SHOP'),
	})
	.strict();

export const verificationQueueItem = z.object({
	id: z.uuid(),
	status: VerificationStatus.schema,
	attempt: z.number().int(),
	subjectType: z.enum(VERIFICATION_SUBJECTS),
	/** Shop id or rider profile id. */
	subjectId: z.uuid(),
	/** Shop name, or the rider's name + vehicle. */
	subjectName: z.string(),
	districtId: z.uuid(),
	districtName: z.string(),
	submittedAt: z.iso.datetime().nullable(),
	/** Minutes waiting since submission (SLA timer). */
	waitingMinutes: z.number().int().nullable(),
	reviewer: z.object({ id: z.uuid(), email: z.string() }).nullable(),
	claimedAt: z.iso.datetime().nullable(),
});
export type VerificationQueueItem = z.infer<typeof verificationQueueItem>;
export const verificationQueuePage = paginatedSchema(verificationQueueItem);

/** Automatic checks shown next to the photos (the reviewer still decides). */
export const verificationChecks = z.object({
	ageYears: z.number().int().nullable(),
	cnicBanned: z.boolean(),
	/** Other applications of the same kind (shop or rider) with the same CNIC, approved or in progress. */
	cnicUsedByOtherShops: z.number().int(),
	shopPhotoDistanceMeters: z.number().int().nullable(),
	shopPhotoInServiceArea: z.boolean().nullable(),
	/** Shops: the map pin is inside a live service area. Riders: null. */
	pinInServiceArea: z.boolean().nullable(),
	payoutTitleMatchesCnicName: z.boolean().nullable(),
});

/** What the reviewer sees about a rider applicant (riders only). */
export const riderApplicantView = z.object({
	id: z.uuid(),
	vehicleClass: z.enum(['BIKE', 'RICKSHAW', 'PICKUP']),
	vehicleNumber: z.string().nullable(),
	vehicleCapacityKg: z.number().int().nullable(),
	emergencyContactName: z.string().nullable(),
	/** Full number: the reviewer calls this person. */
	emergencyContactPhone: z.string().nullable(),
	status: z.string(),
	trustTier: z.string(),
});

export const adminVerificationDetail = z.object({
	id: z.uuid(),
	status: VerificationStatus.schema,
	attempt: z.number().int(),
	submittedAt: z.iso.datetime().nullable(),
	decidedAt: z.iso.datetime().nullable(),
	decisionCode: z.string().nullable(),
	decisionReason: z.string().nullable(),
	decisionDetails: z.unknown().nullable(),
	reviewer: z.object({ id: z.uuid(), email: z.string() }).nullable(),
	claimedAt: z.iso.datetime().nullable(),
	/** True when the viewing staff member holds the claim and may decide. */
	claimedByMe: z.boolean(),
	applicant: z.object({
		userId: z.uuid(),
		phoneMasked: z.string(),
		fullName: z.string().nullable(),
	}),
	subjectType: z.enum(VERIFICATION_SUBJECTS),
	/** The items this kind of application must tick before approval. */
	checklist: z.array(z.string()),
	shop: shopView.nullable(),
	rider: riderApplicantView.nullable(),
	districtName: z.string(),
	cnicMasked: z.string().nullable(),
	fullNameOnCnic: z.string().nullable(),
	dateOfBirth: z.iso.date().nullable(),
	payout: payoutView.nullable(),
	documents: z.array(
		verificationDocumentView.extend({
			id: z.uuid(),
			capturedLat: z.number().nullable(),
			capturedLng: z.number().nullable(),
		}),
	),
	checks: verificationChecks,
	/** Earlier attempts of the same shop, newest first. */
	history: z.array(
		z.object({
			id: z.uuid(),
			attempt: z.number().int(),
			status: VerificationStatus.schema,
			decidedAt: z.iso.datetime().nullable(),
			decisionCode: z.string().nullable(),
			decisionReason: z.string().nullable(),
		}),
	),
});
export type AdminVerificationDetail = z.infer<typeof adminVerificationDetail>;

export const approveVerificationBody = z
	.object({
		/** Every item of the application's checklist (shop or rider) — checked by the server. */
		checklist: z.record(z.string().max(40), z.literal(true)),
		note: z.string().trim().max(500).optional(),
	})
	.strict();
export type ApproveVerificationBody = z.input<typeof approveVerificationBody>;

export const rejectVerificationBody = z
	.object({ reasonCode: RejectReason, reason: z.string().trim().min(5).max(500) })
	.strict();
export type RejectVerificationBody = z.input<typeof rejectVerificationBody>;

export const needsInfoBody = z
	.object({
		items: z.array(z.string().trim().min(3).max(200)).min(1).max(10),
		note: z.string().trim().max(500).optional(),
	})
	.strict();
export type NeedsInfoBody = z.input<typeof needsInfoBody>;

export const revealCnicResponse = z.object({ cnic: z.string() });

// ───────────────────────────── admin: auto-accept (D-095) ─────────────────────────────

export const adminAutoAcceptOffBody = z
	.object({
		/** Why staff switched it off (audit-logged). */
		reason: z.string().trim().min(5).max(300),
	})
	.strict();
export type AdminAutoAcceptOffBody = z.input<typeof adminAutoAcceptOffBody>;

export const adminAutoAcceptOffResponse = z.object({
	shopId: z.uuid(),
	autoAccept: z.boolean(),
});
export type AdminAutoAcceptOffResponse = z.infer<typeof adminAutoAcceptOffResponse>;

// ───────────────────────────── admin: shops (11 §2 Shops, D-113) ─────────────────────────────

export const adminShopQuery = paginationQuerySchema
	.extend({
		/** Shop name (English or Urdu), or the owner's phone number. */
		q: z.string().trim().min(1).max(100).optional(),
		status: ShopStatus.schema.optional(),
		districtId: z.uuid().optional(),
	})
	.strict();
export type AdminShopQuery = z.input<typeof adminShopQuery>;

export const adminShopItem = z.object({
	id: z.uuid(),
	name: z.string(),
	nameUr: z.string().nullable(),
	status: ShopStatus.schema,
	/** Why it is suspended (only while SUSPENDED). */
	suspensionSource: SuspensionSource.schema.nullable(),
	isOpenNow: z.boolean(),
	districtName: z.string(),
	ownerName: z.string().nullable(),
	ownerPhoneMasked: z.string(),
	ratingAvg: z.number(),
	ratingCount: z.number().int(),
	createdAt: z.iso.datetime(),
});
export type AdminShopItem = z.infer<typeof adminShopItem>;
export const adminShopPage = paginatedSchema(adminShopItem);
export type AdminShopPage = z.infer<typeof adminShopPage>;

export const adminShopReview = z.object({
	id: z.uuid(),
	stars: z.number().int(),
	tags: z.array(z.string()),
	comment: z.string().nullable(),
	authorFirstName: z.string().nullable(),
	hidden: z.boolean(),
	createdAt: z.iso.datetime(),
});

export const adminShopDetail = adminShopItem.extend({
	ownerUserId: z.uuid(),
	ownerStatus: UserStatus.schema,
	shopType: z.string().nullable(),
	landmarkText: z.string().nullable(),
	addressText: z.string().nullable(),
	lat: z.number(),
	lng: z.number(),
	isOpen: z.boolean(),
	suspendedAt: z.iso.datetime().nullable(),
	suspensionReason: z.string().nullable(),
	holiday: shopHolidayView.nullable(),
	autoAccept: z.boolean(),
	deliveredCount: z.number().int(),
	/** Last 30 days, basis points; null = no decided orders yet. */
	acceptanceRateBps: z.number().int().nullable(),
	activeProducts: z.number().int(),
	unpaidBills: z.object({ count: z.number().int(), amountPaisa: z.number().int() }),
	recentBills: z.array(
		z.object({
			id: z.uuid(),
			periodStart: z.iso.date(),
			periodEnd: z.iso.date(),
			amountPaisa: z.number().int(),
			status: z.enum(['ISSUED', 'PAYMENT_SUBMITTED', 'PAID', 'WAIVED']),
		}),
	),
	recentOrders: z.array(
		z.object({
			id: z.uuid(),
			orderNo: z.string(),
			status: z.string(),
			totalPaisa: z.number().int(),
			placedAt: z.iso.datetime(),
		}),
	),
	reviews: z.array(adminShopReview),
});
export type AdminShopDetail = z.infer<typeof adminShopDetail>;

/**
 * Staff pause or restore a shop (D-113). SUSPENDED by staff stays until staff restore it, even if the
 * owner's account is restored; a shop stopped with the owner's account comes back with the account.
 */
export const adminShopStatusBody = z
	.object({
		status: z.enum(['ACTIVE', 'SUSPENDED']),
		reason: z.string().trim().min(5).max(500),
	})
	.strict();
export type AdminShopStatusBody = z.input<typeof adminShopStatusBody>;
