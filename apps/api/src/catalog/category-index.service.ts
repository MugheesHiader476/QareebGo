/**
 * In-memory view of the ACTIVE category tree + keyword index (docs/plan/07 §2.2).
 * The suggester answers from memory (< 1 ms); the index rebuilds when categories or keywords
 * change. Each API process checks a cheap "version" at most every VERSION_CHECK_MS, and admin
 * edits on this process call `invalidate()` so they apply at once.
 */
import { Injectable } from '@nestjs/common';
import { buildKeywordIndex, type KeywordIndex } from '@qareebgo/shared';
import { PrismaService } from '../prisma/prisma.service.js';

const VERSION_CHECK_MS = 15_000;

export type ActiveCategory = {
	id: string;
	parentId: string | null;
	slug: string;
	path: string;
	level: number;
	nameEn: string;
	nameUr: string;
	nameRoman: string | null;
	iconKey: string | null;
	sizeClass: 'S' | 'M' | 'L' | 'XL';
	requiresVehicle: 'BIKE' | 'RICKSHAW' | 'PICKUP' | null;
	isRestricted: boolean;
	sortOrder: number;
};

type Snapshot = {
	version: string;
	categories: ActiveCategory[];
	byId: Map<string, ActiveCategory>;
	leaves: ActiveCategory[];
	index: KeywordIndex;
};

@Injectable()
export class CategoryIndexService {
	private snapshot: Snapshot | null = null;
	private checkedAt = 0;
	private loading: Promise<Snapshot> | null = null;

	constructor(private readonly prisma: PrismaService) {}

	/** Changes whenever any category or keyword is added, edited or removed. */
	async currentVersion(): Promise<string> {
		const [row] = await this.prisma.$queryRaw<
			{ c: bigint; cu: Date | null; k: bigint; kc: Date | null; ks: bigint | null }[]
		>`
			SELECT (SELECT count(*) FROM categories) AS c,
			       (SELECT max(updated_at) FROM categories) AS cu,
			       (SELECT count(*) FROM category_keywords) AS k,
			       (SELECT max(created_at) FROM category_keywords) AS kc,
			       (SELECT sum(weight) FROM category_keywords) AS ks`;
		return [row?.c, row?.cu?.getTime() ?? 0, row?.k, row?.kc?.getTime() ?? 0, row?.ks ?? 0].join(
			'.',
		);
	}

	async get(): Promise<Snapshot> {
		if (this.snapshot && Date.now() - this.checkedAt < VERSION_CHECK_MS) return this.snapshot;
		this.loading ??= this.refresh().finally(() => {
			this.loading = null;
		});
		return this.loading;
	}

	/** Forget the cached snapshot (after an admin change on this process). */
	invalidate(): void {
		this.checkedAt = 0;
		this.snapshot = null;
	}

	private async refresh(): Promise<Snapshot> {
		const version = await this.currentVersion();
		this.checkedAt = Date.now();
		if (this.snapshot?.version === version) return this.snapshot;

		const rows = await this.prisma.category.findMany({
			orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { slug: 'asc' }],
			include: { keywords: { select: { term: true, weight: true } } },
		});
		// A category is live only if it and every ancestor are active.
		const inactive = rows.filter((r) => !r.isActive).map((r) => `${r.path}`);
		const live = rows.filter(
			(r) => r.isActive && !inactive.some((p) => r.path === p || r.path.startsWith(`${p}.`)),
		);
		const categories: ActiveCategory[] = live.map((r) => ({
			id: r.id,
			parentId: r.parentId,
			slug: r.slug,
			path: r.path,
			level: r.level,
			nameEn: r.nameEn,
			nameUr: r.nameUr,
			nameRoman: r.nameRoman,
			iconKey: r.iconKey,
			sizeClass: r.defaultSizeClass,
			requiresVehicle: r.requiresVehicle,
			isRestricted: r.isRestricted,
			sortOrder: r.sortOrder,
		}));
		const leaves = categories.filter((c) => c.level === 3);
		const keywordsById = new Map(live.map((r) => [r.id, r.keywords]));
		const index = buildKeywordIndex(
			leaves.map((leaf) => ({
				id: leaf.id,
				names: [leaf.nameEn, leaf.nameUr, leaf.nameRoman ?? ''].filter(Boolean),
				keywords: keywordsById.get(leaf.id) ?? [],
			})),
		);
		this.snapshot = {
			version,
			categories: sortTree(categories),
			byId: new Map(categories.map((c) => [c.id, c])),
			leaves,
			index,
		};
		return this.snapshot;
	}
}

/** Parents before children, siblings by sortOrder — the order the apps display. */
export function sortTree<
	T extends { id: string; parentId: string | null; sortOrder: number; slug: string },
>(items: readonly T[]): T[] {
	const children = new Map<string | null, T[]>();
	for (const item of items)
		children.set(item.parentId, [...(children.get(item.parentId) ?? []), item]);
	const ids = new Set(items.map((i) => i.id));
	const out: T[] = [];
	const visit = (parentId: string | null) => {
		const list = (children.get(parentId) ?? []).sort(
			(a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug),
		);
		for (const item of list) {
			out.push(item);
			visit(item.id);
		}
	};
	visit(null);
	// Orphans (parent filtered out) are dropped on purpose.
	return out.filter((i) => i.parentId === null || ids.has(i.parentId));
}
