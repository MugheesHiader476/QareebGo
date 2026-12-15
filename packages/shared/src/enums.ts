/**
 * Fixed value lists shared by the database (Postgres enums), API and apps.
 * Source: docs/plan/04-database.md. Each list is a readonly tuple + a Zod schema + a type.
 * Adding a value here requires a matching database migration.
 */
import { z } from 'zod';

const list = <const T extends readonly [string, ...string[]]>(values: T) => ({
	values,
	schema: z.enum(values),
});

export const Lang = list(['ur', 'en']);
export type Lang = (typeof Lang.values)[number];

export const UserStatus = list(['ACTIVE', 'SUSPENDED', 'BANNED', 'DELETED']);
export type UserStatus = (typeof UserStatus.values)[number];

export const Role = list(['BUYER', 'SHOP_OWNER', 'RIDER']);
export type Role = (typeof Role.values)[number];

/**
 * One phone number = one account type (D-082): a buyer, a shop owner or a rider — never two.
 * Older rows holding several roles resolve by SHOP_OWNER > RIDER > BUYER.
 */
export type AccountType = Role;
export function accountTypeOf(roles: readonly Role[]): AccountType {
	if (roles.includes('SHOP_OWNER')) return 'SHOP_OWNER';
	if (roles.includes('RIDER')) return 'RIDER';
	return 'BUYER';
}

export const AdminRole = list(['SUPER_ADMIN', 'OPS', 'FINANCE', 'CATALOG', 'SUPPORT']);
export type AdminRole = (typeof AdminRole.values)[number];

/** Who performs an action — used by the state machines and audit logs. */
export const Actor = list(['BUYER', 'SHOP', 'RIDER', 'ADMIN', 'SYSTEM']);
export type Actor = (typeof Actor.values)[number];

export const VerificationStatus = list([
	'DRAFT',
	'SUBMITTED',
	'UNDER_REVIEW',
	'NEEDS_INFO',
	'APPROVED',
	'REJECTED',
]);
export type VerificationStatus = (typeof VerificationStatus.values)[number];

export const VerificationSubject = list(['SHOP', 'RIDER']);
export type VerificationSubject = (typeof VerificationSubject.values)[number];

export const DocType = list([
	'CNIC_FRONT',
	'CNIC_BACK',
	'SELFIE',
	'SELFIE_WITH_CNIC',
	'SHOP_FRONT',
	'DRIVING_LICENSE',
	'VEHICLE_REGISTRATION',
	'VEHICLE_PHOTO',
	'GUARANTOR_CNIC',
	'OTHER',
]);
export type DocType = (typeof DocType.values)[number];

export const ShopStatus = list(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'CLOSED']);
export type ShopStatus = (typeof ShopStatus.values)[number];

export const ShopDeliveryMode = list(['PLATFORM', 'SELF', 'BOTH']);
export type ShopDeliveryMode = (typeof ShopDeliveryMode.values)[number];

/** How big an item is — decides which vehicle can carry it (docs/plan/07 §1). */
export const SizeClass = list(['S', 'M', 'L', 'XL']);
export type SizeClass = (typeof SizeClass.values)[number];

/** Ordered smallest → largest; a bigger vehicle can always carry a smaller job. */
export const VehicleClass = list(['BIKE', 'RICKSHAW', 'PICKUP']);
export type VehicleClass = (typeof VehicleClass.values)[number];

export const ProductStatus = list([
	'DRAFT',
	'PENDING_REVIEW',
	'ACTIVE',
	'REJECTED',
	'HIDDEN',
	'ARCHIVED',
]);
export type ProductStatus = (typeof ProductStatus.values)[number];

export const StockMode = list(['TOGGLE', 'TRACKED']);
export type StockMode = (typeof StockMode.values)[number];

export const CategorySource = list(['SHOPKEEPER', 'SUGGESTED', 'MASTER', 'ADMIN']);
export type CategorySource = (typeof CategorySource.values)[number];

export const OrderStatus = list([
	'PLACED',
	'CONFIRMED',
	'REJECTED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERED',
	'DELIVERY_FAILED',
	'RETURNED',
	'DISPUTED',
	'COMPLETED',
	'CANCELLED',
]);
export type OrderStatus = (typeof OrderStatus.values)[number];

export const Fulfilment = list(['PLATFORM_DELIVERY', 'SHOP_DELIVERY', 'PICKUP_BY_BUYER']);
export type Fulfilment = (typeof Fulfilment.values)[number];

export const PaymentMethod = list(['COD', 'JAZZCASH', 'EASYPAISA']);
export type PaymentMethod = (typeof PaymentMethod.values)[number];

export const PaymentStatus = list(['PENDING', 'COLLECTED', 'PAID_ONLINE', 'REFUNDED', 'FAILED']);
export type PaymentStatus = (typeof PaymentStatus.values)[number];

export const DeliveryStatus = list([
	'SEARCHING',
	'NO_RIDER_FOUND',
	'ASSIGNED',
	'AT_PICKUP',
	'PICKED_UP',
	'AT_DROP',
	'DELIVERED',
	'FAILED',
	'RETURNING',
	'RETURNED',
	'CANCELLED',
]);
export type DeliveryStatus = (typeof DeliveryStatus.values)[number];

export const OfferResponse = list(['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'LOST']);
export type OfferResponse = (typeof OfferResponse.values)[number];

export const RiderStatus = list(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED']);
export type RiderStatus = (typeof RiderStatus.values)[number];

/**
 * Why a shop or rider profile is suspended (D-113). ACCOUNT = the owner's whole account was suspended
 * or banned; restoring the account brings it back. STAFF = staff stopped the shop or rider itself; it
 * stays stopped until staff restore it. STRIKES = three strikes in 7 days (riders, D-069).
 */
export const SuspensionSource = list(['ACCOUNT', 'STAFF', 'STRIKES']);
export type SuspensionSource = (typeof SuspensionSource.values)[number];

/**
 * Why staff must look at an order now (D-113). SHOP_OWNER_STOPPED = the shop owner's account was
 * suspended or banned while the order was already out or coming back, so the owner cannot finish it;
 * RIDER_STOPPED_WITH_PARCEL = the rider was suspended or banned while holding the parcel.
 */
/** Staff alerts (D-114, D-117): shown in the panel bell; each kind emails once per order. */
export const StaffAlertKind = list([
	'SHOP_OWNER_STOPPED',
	'RIDER_STOPPED_WITH_PARCEL',
	'SHOP_NOT_ACKNOWLEDGED',
	'ORDER_STUCK',
	'NO_RIDER_FOUND_AGAIN',
	'DELIVERY_FAILED',
	'RECONCILIATION_FAILED',
]);
export type StaffAlertKind = (typeof StaffAlertKind.values)[number];

export const RiderAvailability = list(['OFFLINE', 'ONLINE', 'ON_JOB']);
export type RiderAvailability = (typeof RiderAvailability.values)[number];

export const TrustTier = list(['NEW', 'STANDARD', 'TRUSTED']);
export type TrustTier = (typeof TrustTier.values)[number];

export const ProofKind = list(['PICKUP', 'DELIVERY', 'RETURN', 'DAMAGE']);
export type ProofKind = (typeof ProofKind.values)[number];

export const LedgerAccountType = list(['ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE']);
export type LedgerAccountType = (typeof LedgerAccountType.values)[number];

export const LedgerDirection = list(['DEBIT', 'CREDIT']);
export type LedgerDirection = (typeof LedgerDirection.values)[number];

export const LedgerTransactionKind = list([
	'ORDER_DELIVERED',
	'SHOP_DELIVERY_COMMISSION',
	'COD_DEPOSIT',
	'PAYOUT',
	'REFUND',
	'ADJUSTMENT',
	'ONLINE_PAYMENT',
	'SHOP_PAYMENT',
]);
export type LedgerTransactionKind = (typeof LedgerTransactionKind.values)[number];

export const CommissionScope = list(['GLOBAL', 'DISTRICT', 'CATEGORY', 'SHOP']);
export type CommissionScope = (typeof CommissionScope.values)[number];

export const PayoutStatus = list(['DRAFT', 'APPROVED', 'PAID', 'FAILED']);
export type PayoutStatus = (typeof PayoutStatus.values)[number];

export const CashDepositStatus = list(['SUBMITTED', 'VERIFIED', 'REJECTED']);
export type CashDepositStatus = (typeof CashDepositStatus.values)[number];

export const PayoutMethod = list(['JAZZCASH', 'EASYPAISA', 'BANK', 'OFFICE']);
export type PayoutMethod = (typeof PayoutMethod.values)[number];

export const TicketCategory = list([
	'MISSING_ITEM',
	'DAMAGED',
	'WRONG_ITEM',
	'NOT_DELIVERED',
	'RIDER_BEHAVIOUR',
	'PAYMENT',
	'OTHER',
]);
export type TicketCategory = (typeof TicketCategory.values)[number];

export const TicketStatus = list(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED']);
export type TicketStatus = (typeof TicketStatus.values)[number];

export const ReviewTarget = list(['SHOP', 'RIDER', 'PRODUCT']);
export type ReviewTarget = (typeof ReviewTarget.values)[number];

export const FilePurpose = list([
	'PRODUCT_IMAGE',
	'KYC',
	'PROOF',
	'DEPOSIT_PROOF',
	'TICKET',
	'CHAT',
]);
export type FilePurpose = (typeof FilePurpose.values)[number];
