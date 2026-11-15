/**
 * Sales commission (docs/plan/09-payments-commission-ledger.md §1).
 *
 * Rule resolution, first match wins:
 *   SHOP override → CATEGORY (the item's category, then its parents, nearest first) → DISTRICT → GLOBAL.
 * Only rules valid at the order time are considered. Commission is computed per order line,
 * rounded half-up to whole paisa, optionally clamped by the rule's min/max, and then
 * **snapshotted on the order item** — later rule changes never touch past orders.
 */
import type { CommissionScope } from '../enums';
import { applyBps, assertPaisa, MoneyError, sumPaisa, type Paisa } from './paisa';

export type CommissionRule = {
	id: string;
	scope: CommissionScope;
	/** Shop / category / district id; null for GLOBAL. */
	scopeId: string | null;
	rateBps: number;
	/** Optional per-line minimum and maximum commission, in paisa. */
	minPaisa?: Paisa | null;
	maxPaisa?: Paisa | null;
	validFrom: Date;
	validTo?: Date | null;
};

export type CommissionContext = {
	shopId: string;
	districtId: string;
	/** The item's leaf category first, then each parent up to the department: [leaf, parent, root]. */
	categoryPath: readonly string[];
	at: Date;
};

const isValidAt = (rule: CommissionRule, at: Date) =>
	rule.validFrom.getTime() <= at.getTime() &&
	(!rule.validTo || at.getTime() < rule.validTo.getTime());

/** Returns the rule that applies, or throws if not even a GLOBAL rule exists (a setup error). */
export function resolveCommissionRule(
	rules: readonly CommissionRule[],
	ctx: CommissionContext,
): CommissionRule {
	const active = rules.filter((rule) => isValidAt(rule, ctx.at));
	// If two rules of the same scope overlap, the most recently started one wins.
	const pick = (scope: CommissionScope, scopeId: string | null) =>
		active
			.filter((rule) => rule.scope === scope && rule.scopeId === scopeId)
			.sort((a, b) => b.validFrom.getTime() - a.validFrom.getTime())[0];

	const found =
		pick('SHOP', ctx.shopId) ??
		ctx.categoryPath.map((categoryId) => pick('CATEGORY', categoryId)).find(Boolean) ??
		pick('DISTRICT', ctx.districtId) ??
		pick('GLOBAL', null);

	if (!found) throw new MoneyError('No commission rule applies — a GLOBAL rule must always exist');
	return found;
}

/** Commission for one order line (`lineTotal` = unit price × quantity). */
export function lineCommission(lineTotal: Paisa, rule: CommissionRule): Paisa {
	assertPaisa(lineTotal, 'lineTotal');
	let commission = applyBps(lineTotal, rule.rateBps);
	if (rule.minPaisa != null) commission = Math.max(commission, rule.minPaisa);
	if (rule.maxPaisa != null) commission = Math.min(commission, rule.maxPaisa);
	// Never take more than the line is worth.
	return Math.min(commission, lineTotal);
}

export type CommissionLineInput = {
	lineTotal: Paisa;
	categoryPath: readonly string[];
};

export type CommissionLineResult = {
	lineTotal: Paisa;
	ruleId: string;
	rateBps: number;
	commission: Paisa;
};

/** Commission for a whole order: one result per line (stored on order_items) plus the total. */
export function orderCommission(
	rules: readonly CommissionRule[],
	order: { shopId: string; districtId: string; at: Date; lines: readonly CommissionLineInput[] },
): { lines: CommissionLineResult[]; total: Paisa } {
	const lines = order.lines.map((line) => {
		const rule = resolveCommissionRule(rules, {
			shopId: order.shopId,
			districtId: order.districtId,
			categoryPath: line.categoryPath,
			at: order.at,
		});
		return {
			lineTotal: line.lineTotal,
			ruleId: rule.id,
			rateBps: rule.rateBps,
			commission: lineCommission(line.lineTotal, rule),
		};
	});
	return { lines, total: sumPaisa(lines.map((line) => line.commission)) };
}
