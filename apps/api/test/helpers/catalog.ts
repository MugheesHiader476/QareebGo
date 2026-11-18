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

/** A shop for an existing user, directly in the database (the onboarding flow has its own tests). */
export async function createShop(
	prisma: PrismaService,
	ownerUserId: string,
	districtId: string,
	status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' = 'ACTIVE',
) {
	await prisma.userRole.upsert({
		where: { userId_role: { userId: ownerUserId, role: 'SHOP_OWNER' } },
		create: { userId: ownerUserId, role: 'SHOP_OWNER' },
		update: {},
	});
	return prisma.shop.create({
		data: {
			ownerUserId,
			districtId,
			name: 'Test Kiryana Store',
			slug: `shop-${ownerUserId.slice(-12)}`,
			lat: 31.52,
			lng: 74.35,
			status,
		},
	});
}
