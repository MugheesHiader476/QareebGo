/**
 * Server-side pricing for checkout (docs/plan/08 §4, 09 §1; CLAUDE.md rules 1–2).
 * The app sends only shop, products, quantities and address; every amount is computed here.
 * The same function prices the quote and re-prices inside the order transaction.
 */
import { Injectable } from '@nestjs/common';
import {
	type CommissionRule,
	DEFAULT_DELIVERY_FEE_RULES,
	deliveryFee,
	type DeliveryFeeRule,
	isShopOpenAt,
	orderCommission,
	type QuoteResponse,
	requiredVehicle,
	type VehicleClass,
} from '@qareebgo/shared';
import { AppError } from '../common/app-error.js';
import { CategoryIndexService } from '../catalog/category-index.service.js';
import { StorageService } from '../files/storage.service.js';
import type { Db } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { shopHoliday } from '../shops/shop-access.js';

export type PriceInput = {
	shopId: string;
	items: { productId: string; quantity: number }[];
	addressId: string;
};

export type PricedLine = QuoteResponse['lines'][number] & {
	categoryId: string;
	sizeClass: 'S' | 'M' | 'L' | 'XL';
	stockMode: 'TOGGLE' | 'TRACKED';
	weightGrams: number | null;
};

export type Priced = Omit<QuoteResponse, 'quoteId' | 'expiresAt' | 'lines'> & {
	lines: PricedLine[];
	shopRow: {
		id: string;
		districtId: string;
		deliveryMode: 'PLATFORM' | 'SELF' | 'BOTH';
		lat: number;
		lng: number;
		/** Auto-accept is on (D-095), read inside the placing transaction. */
		autoAccept: boolean;
	};
	address: {
		id: string;
		lat: number;
		lng: number;
		landmarkText: string;
		areaName: string | null;
		contactPhone: string | null;
	};
	commission: { lines: { ruleId: string; rateBps: number; commission: number }[]; total: number };
};

/** Prep time assumed for the ETA until the shop gives its own. */
const DEFAULT_PREP_MINUTES = 15;
/** Average town speed for the ETA, km/h. */
const TOWN_SPEED_KMH = 20;

@Injectable()
export class PricingService {
	constructor(
		private readonly categories: CategoryIndexService,
		private readonly settings: SettingsService,
		private readonly storage: StorageService,
	) {}

	async price(db: Db, buyerId: string, input: PriceInput, at = new Date()): Promise<Priced> {
		const address = await db.address.findFirst({
			where: { id: input.addressId, userId: buyerId, deletedAt: null },
		});
		if (!address)
			throw AppError.notFound('ADDRESS_NOT_FOUND', 'Please choose your delivery address again.');
		const shop = await db.shop.findUnique({
			where: { id: input.shopId },
			include: { hours: true, district: true, owner: { select: { status: true } } },
		});
		if (!shop) throw AppError.notFound('SHOP_NOT_FOUND');

		const problems = new Set<QuoteResponse['problems'][number]>();
		// The owner's account must be active too (D-113): a suspended owner cannot answer the order.
		if (shop.status !== 'ACTIVE' || shop.owner.status !== 'ACTIVE')
			problems.add('SHOP_UNAVAILABLE');
		if (shop.ownerUserId === buyerId) problems.add('OWN_SHOP');
		const isOpenNow = isShopOpenAt(
			{ isOpen: shop.isOpen, hours: shop.hours, holiday: shopHoliday(shop) },
			at,
		);
		if (!isOpenNow) problems.add('SHOP_CLOSED');

		const snapshot = await this.categories.get();
		const products = await db.product.findMany({
			where: { id: { in: input.items.map((i) => i.productId) }, shopId: shop.id },
			include: { images: { orderBy: { sortOrder: 'asc' }, take: 1, include: { file: true } } },
		});
		const byId = new Map(products.map((p) => [p.id, p]));
		const lines: PricedLine[] = input.items.map((item) => {
			const p = byId.get(item.productId);
			if (!p)
				throw AppError.notFound(
					'PRODUCT_NOT_FOUND',
					'An item in your basket is no longer available.',
				);
			const category = snapshot.byId.get(p.categoryId);
			const tracked = p.stockMode === 'TRACKED';
			const enough = tracked ? (p.stockQty ?? 0) >= item.quantity : p.inStock;
			const available =
				p.status === 'ACTIVE' && p.deletedAt === null && Boolean(category) && enough;
			const unit = Number(p.pricePaisa);
			const file = p.images[0]?.file;
			const variants = (file?.variants as Record<string, string> | null) ?? {};
			return {
				productId: p.id,
				name: p.name,
				nameUr: p.nameUr,
				unitLabel: p.unitLabel,
				thumbUrl:
					file && file.status === 'READY' && file.bucket === 'public'
						? this.storage.publicUrl(variants.thumb ?? file.key)
						: null,
				unitPricePaisa: unit,
				quantity: item.quantity,
				lineTotalPaisa: unit * item.quantity,
				available,
				maxQuantity: tracked && (p.stockQty ?? 0) < item.quantity ? (p.stockQty ?? 0) : null,
				categoryId: p.categoryId,
				sizeClass: p.sizeClass,
				stockMode: p.stockMode,
				weightGrams: p.weightGrams,
			};
		});
		if (lines.some((l) => !l.available)) problems.add('ITEMS_UNAVAILABLE');
		const sellable = lines.filter((l) => l.available);
		const itemsSubtotalPaisa = sellable.reduce((sum, l) => sum + l.lineTotalPaisa, 0);

		// Vehicle from size, weight and category needs; fee from the district's rule for it.
		const vehicle: VehicleClass = requiredVehicle(
			(sellable.length ? sellable : lines).map((l) => ({
				sizeClass: l.sizeClass,
				weightGrams: l.weightGrams,
				quantity: l.quantity,
				requiresVehicle: snapshot.byId.get(l.categoryId)?.requiresVehicle ?? null,
			})),
		);
		const rule = await this.feeRule(db, shop.districtId, vehicle, at);
		const fee = deliveryFee({
			pickup: { lat: shop.lat, lng: shop.lng },
			drop: { lat: address.lat, lng: address.lng },
			rule,
			at,
			roadFactor: shop.district.roadFactor,
		});
		if (fee.straightLineMeters > shop.maxDeliveryKm * 1000) problems.add('OUT_OF_RANGE');
		const minOrderPaisa = Number(shop.minOrderPaisa);
		if (itemsSubtotalPaisa < minOrderPaisa) problems.add('BELOW_MINIMUM');

		const serviceFeePaisa = 0; // service fee switch is off at launch (09 §1)
		const totalPaisa = itemsSubtotalPaisa + fee.feePaisa + serviceFeePaisa;
		const limits = await this.settings.get('order.limits');
		if (totalPaisa > limits.maxOrderValuePaisa) problems.add('ORDER_TOO_LARGE');
		if (totalPaisa > limits.newBuyerCodLimitPaisa) {
			const done = await db.order.count({
				where: { buyerUserId: buyerId, status: { in: ['DELIVERED', 'COMPLETED'] } },
			});
			if (done < limits.newBuyerOrderCount) problems.add('NEW_BUYER_LIMIT');
		}

		const rules = await this.commissionRules(db);
		const commission = sellable.length
			? orderCommission(rules, {
					shopId: shop.id,
					districtId: shop.districtId,
					at,
					lines: sellable.map((l) => ({
						lineTotal: l.lineTotalPaisa,
						categoryPath: this.categoryPath(snapshot, l.categoryId),
					})),
				})
			: { lines: [], total: 0 };

		const travelMinutes = (fee.roadMeters / 1000 / TOWN_SPEED_KMH) * 60;
		const etaMinutes = Math.max(10, Math.ceil((DEFAULT_PREP_MINUTES + travelMinutes) / 5) * 5);

		return {
			shop: { id: shop.id, name: shop.name, nameUr: shop.nameUr, isOpenNow },
			lines,
			itemsSubtotalPaisa,
			deliveryFeePaisa: fee.feePaisa,
			serviceFeePaisa,
			totalPaisa,
			minOrderPaisa,
			vehicleClass: vehicle,
			distanceM: fee.roadMeters,
			etaMinutes,
			canOrder: problems.size === 0,
			problems: [...problems],
			shopRow: {
				id: shop.id,
				districtId: shop.districtId,
				deliveryMode: shop.deliveryMode,
				lat: shop.lat,
				lng: shop.lng,
				autoAccept: shop.autoAccept,
			},
			address: {
				id: address.id,
				lat: address.lat,
				lng: address.lng,
				landmarkText: address.landmarkText,
				areaName: address.areaName,
				contactPhone: address.contactPhone,
			},
			commission: {
				lines: commission.lines.map((l) => ({
					ruleId: l.ruleId,
					rateBps: l.rateBps,
					commission: l.commission,
				})),
				total: commission.total,
			},
		};
	}

	/** Leaf id first, then each parent up to the department (for category commission rules). */
	private categoryPath(
		snapshot: Awaited<ReturnType<CategoryIndexService['get']>>,
		leafId: string,
	): string[] {
		const path: string[] = [];
		let current = snapshot.byId.get(leafId);
		while (current) {
			path.push(current.id);
			current = current.parentId ? snapshot.byId.get(current.parentId) : undefined;
		}
		return path.length ? path : [leafId];
	}

	async feeRule(
		db: Db,
		districtId: string,
		vehicle: VehicleClass,
		at: Date,
	): Promise<DeliveryFeeRule> {
		const row = await db.deliveryFeeRule.findFirst({
			where: {
				districtId,
				vehicleClass: vehicle,
				validFrom: { lte: at },
				OR: [{ validTo: null }, { validTo: { gt: at } }],
			},
			orderBy: { validFrom: 'desc' },
		});
		if (!row) return DEFAULT_DELIVERY_FEE_RULES[vehicle];
		return {
			vehicleClass: row.vehicleClass,
			basePaisa: Number(row.basePaisa),
			perKmPaisa: Number(row.perKmPaisa),
			minPaisa: Number(row.minPaisa),
			freeKm: row.freeKm,
			platformCutBps: row.platformCutBps,
			nightSurchargeBps: row.nightSurchargeBps,
		};
	}

	private async commissionRules(db: Db): Promise<CommissionRule[]> {
		const rows = await db.commissionRule.findMany();
		return rows.map((r) => ({
			id: r.id,
			scope: r.scope,
			scopeId: r.scopeId,
			rateBps: r.rateBps,
			minPaisa: r.minPaisa === null ? null : Number(r.minPaisa),
			maxPaisa: r.maxPaisa === null ? null : Number(r.maxPaisa),
			validFrom: r.validFrom,
			validTo: r.validTo,
		}));
	}
}
