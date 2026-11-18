/**
 * Category suggestion for "add product" (docs/plan/07 §2):
 *   barcode → master product → keyword scorer → AI fallback (only when unsure) → category browser.
 * Every answer is limited to ACTIVE leaf categories (the allow-list). Each request is logged so
 * the learning loop can see what shopkeepers chose instead (recordChoice).
 */
import { Injectable, Logger } from '@nestjs/common';
import {
	type CategorySuggestion,
	type SuggestCategoryResponse,
	scoreText,
	searchKey,
	extractQuantity,
	stripContactInfo,
} from '@qareebgo/shared';
import { v7 as uuidv7 } from 'uuid';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { type ActiveCategory, CategoryIndexService } from './category-index.service.js';
import { CatalogService } from './catalog.service.js';
import { CategoryLlm } from './llm/category-llm.js';

/** Keyword answers at or above this confidence are trusted without asking the AI. */
export const KEYWORD_CONFIDENT = 0.33;
/** A master product name this similar to the typed text is offered as "this item?". */
const MASTER_MATCH = 0.6;
const LLM_CACHE_DAYS = 90;

type Ranked = { categoryId: string; confidence: number };

@Injectable()
export class SuggestService {
	private readonly logger = new Logger('Suggest');

	constructor(
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly rateLimit: RateLimitService,
		private readonly settings: SettingsService,
		private readonly categories: CategoryIndexService,
		private readonly catalog: CatalogService,
		private readonly llm: CategoryLlm,
	) {}

	async suggest(
		shopId: string,
		input: { text: string; description?: string; barcode?: string },
	): Promise<SuggestCategoryResponse> {
		const snapshot = await this.categories.get();
		const text = stripContactInfo(input.text).trim();
		let source: SuggestCategoryResponse['source'] = 'NONE';
		let masterProduct: SuggestCategoryResponse['masterProduct'] = null;
		let ranked: Ranked[] = [];

		// 1. Barcode → master product.
		if (input.barcode) {
			const found = await this.catalog.searchMasterProducts({ barcode: input.barcode, limit: 1 });
			masterProduct = found.items[0] ?? null;
		}
		// 2. Known item by name.
		if (!masterProduct && text) {
			const best = await this.catalog.bestMasterMatch(text);
			if (best && best.score >= MASTER_MATCH)
				masterProduct = await this.catalog.masterView(best.id);
		}
		if (masterProduct && snapshot.byId.has(masterProduct.categoryId)) {
			source = 'MASTER';
			ranked = [{ categoryId: masterProduct.categoryId, confidence: 0.95 }];
		}

		// 3. Keyword scorer (always: fills the remaining slots after a master match).
		const keyword = scoreText(snapshot.index, text, 3);
		for (const k of keyword) {
			if (ranked.length < 3 && !ranked.some((r) => r.categoryId === k.categoryId)) ranked.push(k);
		}
		if (source === 'NONE' && keyword.length) source = 'KEYWORD';

		// 4. AI fallback only when the deterministic steps are unsure.
		const unsure = source !== 'MASTER' && (keyword[0]?.confidence ?? 0) < KEYWORD_CONFIDENT;
		if (unsure && text) {
			const ai = await this.askLlm(shopId, text, input.description, snapshot.leaves);
			if (ai.length) {
				source = 'LLM';
				const merged = [...ai];
				for (const k of keyword) {
					if (merged.length < 3 && !merged.some((m) => m.categoryId === k.categoryId))
						merged.push(k);
				}
				ranked = merged;
			}
		}

		const suggestions = this.toSuggestions(ranked, snapshot.byId);
		const suggestionId = uuidv7();
		await this.prisma.categorySuggestionLog.create({
			data: {
				id: suggestionId,
				shopId,
				inputText: text.slice(0, 200),
				suggestedIds: suggestions.map((s) => s.categoryId),
				source: source === 'NONE' ? null : source,
			},
		});
		return { suggestionId, source, masterProduct, suggestions };
	}

	/** Only categories in the active allow-list survive; at most 3. */
	private toSuggestions(ranked: Ranked[], byId: Map<string, ActiveCategory>): CategorySuggestion[] {
		const out: CategorySuggestion[] = [];
		for (const r of ranked) {
			const c = byId.get(r.categoryId);
			if (!c || c.level !== 3 || out.some((o) => o.categoryId === c.id)) continue;
			out.push({
				categoryId: c.id,
				path: c.path,
				nameEn: c.nameEn,
				nameUr: c.nameUr,
				isRestricted: c.isRestricted,
				confidence: r.confidence,
			});
			if (out.length === 3) break;
		}
		return out;
	}

	private async askLlm(
		shopId: string,
		text: string,
		description: string | undefined,
		leaves: readonly ActiveCategory[],
	): Promise<Ranked[]> {
		if (!this.llm.enabled) return [];
		const allowed = new Set(leaves.map((l) => l.id));
		const cacheKey = searchKey(text).slice(0, 200);
		if (!cacheKey) return [];

		const cached = await this.prisma.categorySuggestionCache.findUnique({
			where: { normalisedText: cacheKey },
		});
		if (cached && cached.createdAt.getTime() > Date.now() - LLM_CACHE_DAYS * 86_400_000) {
			// Categories may have been switched off since: re-check against today's allow-list.
			return (cached.suggestions as Ranked[]).filter((s) => allowed.has(s.categoryId));
		}

		const cfg = await this.settings.get('llm');
		const perShop = await this.rateLimit.hit(`llm:shop:${shopId}`, cfg.perShopPerHour, 3600);
		if (!perShop.allowed) return [];
		const budgetKey = `llm:cost:${new Date().toISOString().slice(0, 10)}`;
		const spent = Number(await this.redis.client.get(budgetKey));
		if (spent >= cfg.dailyBudgetPaisa) {
			this.logger.warn('Daily AI budget reached — suggestions use keywords only until tomorrow');
			return [];
		}

		const result = await this.llm.classify(
			{
				text: text.slice(0, 120),
				description: description ? stripContactInfo(description).slice(0, 200) : undefined,
			},
			leaves.map((l) => ({ id: l.id, nameEn: l.nameEn, nameUr: l.nameUr, path: l.path })),
		);
		if (!result) return [];
		await this.redis.client
			.multi()
			.incrby(budgetKey, result.costPaisa)
			.expire(budgetKey, 2 * 86_400)
			.exec();
		const valid = result.suggestions.filter((s) => allowed.has(s.categoryId)).slice(0, 3);
		await this.prisma.categorySuggestionCache.upsert({
			where: { normalisedText: cacheKey },
			create: { normalisedText: cacheKey, suggestions: valid, source: 'LLM' },
			update: { suggestions: valid, source: 'LLM', createdAt: new Date() },
		});
		return valid;
	}

	/**
	 * Learning loop (07 §2.4): remember which category the shopkeeper finally chose. If it was not
	 * among the suggestions, the typed words become a keyword candidate for staff to approve.
	 */
	async recordChoice(
		shopId: string,
		suggestionId: string,
		chosenCategoryId: string,
		productId: string,
	): Promise<void> {
		const log = await this.prisma.categorySuggestionLog.findFirst({
			where: { id: suggestionId, shopId },
		});
		if (!log) return;
		await this.prisma.categorySuggestionLog.update({
			where: { id: log.id },
			data: { chosenId: chosenCategoryId, productId },
		});
		if (log.suggestedIds[0] === chosenCategoryId) return;
		await this.addCandidate(chosenCategoryId, log.inputText, 'OVERRIDE');
	}

	/** Adds (or counts again) a keyword candidate made from a product name. */
	async addCandidate(categoryId: string, text: string, source: 'OVERRIDE' | 'RECATEGORISE') {
		// Stored as typed (lowercase, without the quantity); matching folds spellings itself.
		const term = extractQuantity(stripContactInfo(text))
			.name.replace(/[^\p{L}\p{N}\s]/gu, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 60);
		if (term.length < 2) return;
		const known = await this.prisma.categoryKeyword.findFirst({ where: { categoryId, term } });
		if (known) return;
		await this.prisma.keywordCandidate.upsert({
			where: { categoryId_term: { categoryId, term } },
			create: { categoryId, term, source },
			update: { hits: { increment: 1 } },
		});
	}

	/** Category ids suggested in one of this shop's suggestion requests (null if not the shop's). */
	async suggestedIdsFor(shopId: string, suggestionId: string): Promise<string[] | null> {
		const log = await this.prisma.categorySuggestionLog.findFirst({
			where: { id: suggestionId, shopId },
			select: { suggestedIds: true },
		});
		return log?.suggestedIds ?? null;
	}

	/** The active leaf with this id, or null (switched off since). */
	async requireLeafOrNull(categoryId: string): Promise<ActiveCategory | null> {
		const category = (await this.categories.get()).byId.get(categoryId);
		return category && category.level === 3 ? category : null;
	}

	/** Throws unless the category is an active leaf (the allow-list for products). */
	async requireLeaf(categoryId: string): Promise<ActiveCategory> {
		const snapshot = await this.categories.get();
		const category = snapshot.byId.get(categoryId);
		if (!category || category.level !== 3)
			throw AppError.unprocessable('CATEGORY_INVALID', 'Please choose a category from the list.');
		return category;
	}
}
