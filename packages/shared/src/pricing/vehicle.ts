/**
 * Which vehicle a delivery needs (docs/plan/07-catalog-and-categories.md §1).
 *
 *   size S or M → BIKE · L → RICKSHAW · XL → PICKUP
 *   total weight > 15 kg → at least RICKSHAW · > 300 kg → PICKUP
 *   a category's `requires_vehicle` (e.g. freezers → PICKUP) applies if stricter
 *   the shop may upgrade the vehicle, never downgrade it.
 */
import { VehicleClass, type SizeClass } from '../enums';

const SIZE_TO_VEHICLE: Record<SizeClass, VehicleClass> = {
	S: 'BIKE',
	M: 'BIKE',
	L: 'RICKSHAW',
	XL: 'PICKUP',
};

export const BIKE_MAX_WEIGHT_KG = 15;
export const RICKSHAW_MAX_WEIGHT_KG = 300;

const rank = (vehicle: VehicleClass) => VehicleClass.values.indexOf(vehicle);

/** The larger of two vehicle classes. */
export const maxVehicle = (a: VehicleClass, b: VehicleClass): VehicleClass =>
	rank(a) >= rank(b) ? a : b;

/** True if `vehicle` can carry a job that needs `required` (bigger can carry smaller). */
export const canCarry = (vehicle: VehicleClass, required: VehicleClass): boolean =>
	rank(vehicle) >= rank(required);

export type ParcelItem = {
	sizeClass: SizeClass;
	/** Weight of ONE unit in grams, if known. */
	weightGrams?: number | null;
	quantity: number;
	/** The category's `requires_vehicle`, if any. */
	requiresVehicle?: VehicleClass | null;
};

export function totalWeightKg(items: readonly ParcelItem[]): number {
	const grams = items.reduce((sum, item) => sum + (item.weightGrams ?? 0) * item.quantity, 0);
	return grams / 1000;
}

/** Minimum vehicle for a set of items, optionally upgraded by the shop. */
export function requiredVehicle(
	items: readonly ParcelItem[],
	shopChoice?: VehicleClass | null,
): VehicleClass {
	if (items.length === 0) throw new RangeError('A parcel needs at least one item');
	let vehicle: VehicleClass = 'BIKE';
	for (const item of items) {
		vehicle = maxVehicle(vehicle, SIZE_TO_VEHICLE[item.sizeClass]);
		if (item.requiresVehicle) vehicle = maxVehicle(vehicle, item.requiresVehicle);
	}
	const kg = totalWeightKg(items);
	if (kg > RICKSHAW_MAX_WEIGHT_KG) vehicle = maxVehicle(vehicle, 'PICKUP');
	else if (kg > BIKE_MAX_WEIGHT_KG) vehicle = maxVehicle(vehicle, 'RICKSHAW');
	return shopChoice ? maxVehicle(vehicle, shopChoice) : vehicle;
}
