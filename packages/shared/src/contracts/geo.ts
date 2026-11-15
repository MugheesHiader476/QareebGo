/**
 * Districts, service areas and saved addresses (docs/plan/04 §3.2, 06 §2 Geo & addresses).
 * The district of an address is decided by the SERVER from its GPS point — never by the app.
 */
import { z } from 'zod';
import { pkMobileSchema } from '../schemas/common';

export const MAX_ADDRESSES = 10;

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const districtView = z.object({
	id: z.uuid(),
	slug: z.string(),
	nameEn: z.string(),
	nameUr: z.string(),
	province: z.string(),
	center: z.object({ lat, lng }),
});
export type DistrictView = z.infer<typeof districtView>;
export const districtList = z.object({ items: z.array(districtView) });

export const geoResolveQuery = z.object({
	lat: z.coerce.number().min(-90).max(90),
	lng: z.coerce.number().min(-180).max(180),
});

export const geoResolveResponse = z.object({
	/** True if QareebGo delivers at this point. */
	inServiceArea: z.boolean(),
	district: z.object({ id: z.uuid(), nameEn: z.string(), nameUr: z.string() }).nullable(),
	serviceArea: z
		.object({ id: z.uuid(), name: z.string(), nameUr: z.string().nullable() })
		.nullable(),
});
export type GeoResolveResponse = z.infer<typeof geoResolveResponse>;

export const AddressLabel = z.enum(['HOME', 'SHOP', 'WORK', 'OTHER']);

const landmark = z
	.string()
	.trim()
	.min(3, 'Please describe a nearby landmark (e.g. "near Jamia Masjid, Ward 5")')
	.max(200);

export const createAddressBody = z
	.object({
		label: AddressLabel.default('HOME'),
		landmarkText: landmark,
		areaName: z.string().trim().max(80).optional(),
		lat,
		lng,
		/** Phone the rider should call for this address, if different from the account phone. */
		contactPhone: pkMobileSchema.optional(),
		isDefault: z.boolean().optional(),
	})
	.strict();
export type CreateAddressBody = z.input<typeof createAddressBody>;

export const updateAddressBody = z
	.object({
		label: AddressLabel.optional(),
		landmarkText: landmark.optional(),
		areaName: z.string().trim().max(80).nullable().optional(),
		lat: lat.optional(),
		lng: lng.optional(),
		contactPhone: pkMobileSchema.nullable().optional(),
		isDefault: z.literal(true).optional(),
	})
	.strict()
	.refine((v) => (v.lat === undefined) === (v.lng === undefined), {
		message: 'Send lat and lng together',
		path: ['lat'],
	})
	.refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateAddressBody = z.input<typeof updateAddressBody>;

export const addressView = z.object({
	id: z.uuid(),
	label: AddressLabel,
	landmarkText: z.string(),
	areaName: z.string().nullable(),
	lat,
	lng,
	contactPhone: z.string().nullable(),
	isDefault: z.boolean(),
	districtId: z.uuid(),
	districtNameEn: z.string(),
	districtNameUr: z.string(),
});
export type AddressView = z.infer<typeof addressView>;
export const addressList = z.object({ items: z.array(addressView) });
