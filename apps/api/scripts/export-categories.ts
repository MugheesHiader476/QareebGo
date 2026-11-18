/**
 * Writes the database's category tree + keywords back to packages/category-seed/categories.json
 * (docs/plan/07 §1: admins edit categories in the panel; run this each release so git matches).
 *   pnpm --filter @qareebgo/api categories:export
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { buildTree, categoryTree, type FlatCategory } from '@qareebgo/category-seed';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string }),
});
const target = fileURLToPath(
	new URL('../../../packages/category-seed/categories.json', import.meta.url),
);

async function main() {
	const categories = await prisma.category.findMany({
		where: { isActive: true },
		include: { keywords: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
	});
	const slugById = new Map(categories.map((c) => [c.id, c.slug]));
	const rows: FlatCategory[] = categories.map((c) => ({
		slug: c.slug,
		parentSlug: c.parentId ? (slugById.get(c.parentId) ?? null) : null,
		path: c.path,
		level: c.level as 1 | 2 | 3,
		nameEn: c.nameEn,
		nameUr: c.nameUr,
		nameRoman: c.nameRoman ?? c.nameEn,
		iconKey: c.iconKey,
		defaultSizeClass: c.defaultSizeClass,
		requiresVehicle: c.requiresVehicle,
		isRestricted: c.isRestricted,
		sortOrder: c.sortOrder,
		keywords: c.keywords.map((k) => ({ term: k.term, lang: k.lang })),
	}));
	const tree = buildTree(rows, {
		version: categoryTree.version + 1,
		excluded: categoryTree.excluded,
	});
	writeFileSync(target, `${JSON.stringify(tree, null, '\t')}\n`);
	console.log(`exported ${rows.length} categories to ${target}`);
}

main()
	.catch((error: unknown) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => prisma.$disconnect());
