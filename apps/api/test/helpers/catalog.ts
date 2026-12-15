/** Catalog test data: the real category tree from @qareebgo/category-seed, and approved shops. */
import { categoryTree, flattenTree } from '@qareebgo/category-seed';
import type { PrismaService } from '../../src/prisma/prisma.service.js';

/** Inserts the full reviewed tree + keywords (same data the seed script loads). Returns slug → id. */
export async function seedCategories(prisma: PrismaService): Promise<Map<string, string>> {
	const ids = new Map<string, string>();
	for (const row of flattenTree(categoryTree)) {
		const created = await prisma.category.create({
			data: {
				slug: row.slug,
				parentId: row.parentSlug ? ids.get(row.parentSlug) : null,
				path: row.path,
				level: row.level,
				nameEn: row.nameEn,
				nameUr: row.nameUr,
				nameRoman: row.nameRoman,
				iconKey: row.iconKey,
				defaultSizeClass: row.defaultSizeClass,
				requiresVehicle: row.requiresVehicle,
				isRestricted: row.isRestricted,
				sortOrder: row.sortOrder,
			},
		});
		ids.set(row.slug, created.id);
		if (row.keywords.length) {
			await prisma.categoryKeyword.createMany({
				data: row.keywords.map((k) => ({
					categoryId: created.id,
					term: k.term.toLowerCase(),
					lang: k.lang,
					weight: 2,
				})),
				skipDuplicates: true,
			});
		}
	}
	return ids;
}

type Role = 'BUYER' | 'SHOP_OWNER' | 'RIDER';

/**
 * Test fixture: make a freshly signed-up account the given type (D-082: exactly one type per
 * account — the database refuses a second one). Same as signing up with that type.
 */
export async function setAccountType(prisma: PrismaService, userId: string, role: Role) {
	await prisma.userRole.deleteMany({ where: { userId, role: { not: role } } });
	await prisma.userRole.upsert({
		where: { userId_role: { userId, role } },
		create: { userId, role },
		update: {},
	});
}

/**
 * Test fixture for data created BEFORE D-082 (accounts that hold two types, e.g. the owner's dev
 * database). New data cannot look like this; it exists only to prove the app stays safe with it.
 */
export async function addLegacySecondRole(prisma: PrismaService, userId: string, role: Role) {
	await prisma.$transaction(async (tx) => {
		await tx.$executeRawUnsafe('ALTER TABLE user_roles DISABLE TRIGGER user_roles_one_per_user');
		await tx.userRole.create({ data: { userId, role } });
		await tx.$executeRawUnsafe('ALTER TABLE user_roles ENABLE TRIGGER user_roles_one_per_user');
	});
}

/** A shop for an existing user, directly in the database (the onboarding flow has its own tests). */
export async function createShop(
	prisma: PrismaService,
	ownerUserId: string,
	districtId: string,
	status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' = 'ACTIVE',
) {
	await setAccountType(prisma, ownerUserId, 'SHOP_OWNER');
	return prisma.shop.create({
		data: {
			ownerUserId,
			districtId,
			name: 'Test Kiryana Store',
			slug: `shop-${ownerUserId.slice(-12)}`,
			lat: 31.52,
			lng: 74.35,
			status,
			...(status === 'SUSPENDED' ? { suspensionSource: 'STAFF' as const } : {}),
		},
	});
}
