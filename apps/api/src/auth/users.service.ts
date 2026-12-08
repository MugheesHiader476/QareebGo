/** Users, capabilities and the /me view (docs/plan/05 §2.1). */
import { Injectable } from '@nestjs/common';
import { accountTypeOf, type Capability, type MeResponse, type Role } from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

type CapabilityInput = {
	status: string;
	roles: Role[];
	shopStatus?: string | null;
	riderStatus?: string | null;
};

/**
 * What a person may do right now:
 *   buyer            — an active BUYER account (shop owners and riders never buy — D-082)
 *   shop:onboarding  — has SHOP_OWNER role, shop not yet approved (can edit their application)
 *   shop:active      — shop ACTIVE (list products, take orders)
 *   rider:onboarding / rider:active — same for riders
 */
export function computeCapabilities(input: CapabilityInput): Capability[] {
	if (input.status !== 'ACTIVE') return [];
	const caps: Capability[] = accountTypeOf(input.roles) === 'BUYER' ? ['buyer'] : [];
	if (input.roles.includes('SHOP_OWNER'))
		caps.push(input.shopStatus === 'ACTIVE' ? 'shop:active' : 'shop:onboarding');
	if (input.roles.includes('RIDER'))
		caps.push(input.riderStatus === 'ACTIVE' ? 'rider:active' : 'rider:onboarding');
	return caps;
}

@Injectable()
export class UsersService {
	constructor(private readonly prisma: PrismaService) {}

	/** Loads everything needed for tokens and /me. Throws 401 if the user no longer exists. */
	async load(db: Db, userId: string) {
		const user = await db.user.findUnique({
			where: { id: userId },
			include: {
				roles: true,
				shop: { select: { status: true } },
				riderProfile: { select: { status: true } },
				addresses: { where: { isDefault: true, deletedAt: null }, select: { id: true }, take: 1 },
			},
		});
		if (!user || user.status === 'DELETED') throw AppError.unauthorized();
		const roles = user.roles.map((r) => r.role);
		const capabilities = computeCapabilities({
			status: user.status,
			roles,
			shopStatus: user.shop?.status,
			riderStatus: user.riderProfile?.status,
		});
		return { user, roles, capabilities };
	}

	async me(userId: string, db: Db = this.prisma): Promise<MeResponse> {
		const { user, roles, capabilities } = await this.load(db, userId);
		return {
			id: user.id,
			phone: user.phoneE164,
			fullName: user.fullName,
			preferredLang: user.preferredLang,
			status: user.status,
			roles,
			accountType: accountTypeOf(roles),
			capabilities,
			needsProfile: !user.fullName,
			phoneVerified: user.phoneVerifiedAt !== null,
			hasPassword: user.passwordHash !== null,
			defaultAddressId: user.addresses[0]?.id ?? null,
		};
	}

	assertActive(status: string): void {
		if (status === 'SUSPENDED' || status === 'BANNED') {
			throw AppError.forbidden(
				'ACCOUNT_BLOCKED',
				'Your account is blocked. Please contact QareebGo support.',
			);
		}
	}
}
