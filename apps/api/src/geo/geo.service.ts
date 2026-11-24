/**
 * Districts, service areas and buyers' saved addresses (docs/plan/04 §3.2).
 * Every address query is scoped to its owner (CLAUDE.md rule 5): not yours = 404.
 */
import { Injectable } from '@nestjs/common';
import {
	MAX_ADDRESSES,
	type AddressView,
	type DistrictView,
	type GeoResolveResponse,
	type createAddressBody,
	type updateAddressBody,
} from '@qareebgo/shared';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { foundOr404, ownedBy } from '../auth/ownership.js';
import { requireAccountType } from '../auth/account-type.js';
import { AppError } from '../common/app-error.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

type AddressRow = {
	id: string;
	label: string;
	landmarkText: string;
	areaName: string | null;
	lat: number;
	lng: number;
	contactPhone: string | null;
	isDefault: boolean;
	districtId: string;
	district: { nameEn: string; nameUr: string };
};

const toView = (a: AddressRow): AddressView => ({
	id: a.id,
	label: a.label as AddressView['label'],
	landmarkText: a.landmarkText,
	areaName: a.areaName,
	lat: a.lat,
	lng: a.lng,
	contactPhone: a.contactPhone,
	isDefault: a.isDefault,
	districtId: a.districtId,
	districtNameEn: a.district.nameEn,
	districtNameUr: a.district.nameUr,
});

const withDistrict = { district: { select: { nameEn: true, nameUr: true } } } as const;

@Injectable()
export class GeoService {
	constructor(
		private readonly prisma: PrismaService,
		@InjectEnv() private readonly env: Env,
	) {}

	async liveDistricts(): Promise<DistrictView[]> {
		const rows = await this.prisma.district.findMany({
			where: { isLive: true },
			orderBy: { nameEn: 'asc' },
		});
		return rows.map((d) => ({
			id: d.id,
			slug: d.slug,
			nameEn: d.nameEn,
			nameUr: d.nameUr,
			province: d.province,
			center: { lat: d.centerLat, lng: d.centerLng },
		}));
	}

	/** Which live service area (and district) contains this point, if any. */
	async resolve(lat: number, lng: number, db: Db = this.prisma): Promise<GeoResolveResponse> {
		const rows = await db.$queryRaw<
			{
				area_id: string;
				area_name: string;
				area_name_ur: string | null;
				district_id: string;
				name_en: string;
				name_ur: string;
			}[]
		>`
			SELECT sa.id AS area_id, sa.name AS area_name, sa.name_ur AS area_name_ur,
			       d.id AS district_id, d.name_en, d.name_ur
			FROM service_areas sa
			JOIN districts d ON d.id = sa.district_id
			WHERE sa.is_active AND d.is_live
			  AND ST_Covers(sa.boundary, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography)
			ORDER BY ST_Area(sa.boundary) ASC
			LIMIT 1`;
		const row = rows[0] ?? (await this.devAnywhere(db));
		if (!row) return { inServiceArea: false, district: null, serviceArea: null };
		return {
			inServiceArea: true,
			district: { id: row.district_id, nameEn: row.name_en, nameUr: row.name_ur },
			serviceArea: { id: row.area_id, name: row.area_name, nameUr: row.area_name_ur },
		};
	}

	async listAddresses(user: AuthUser): Promise<AddressView[]> {
		const rows = await this.prisma.address.findMany({
			where: { ...ownedBy(user), deletedAt: null },
			include: withDistrict,
			orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
		});
		return rows.map(toView);
	}

	async createAddress(
		user: AuthUser,
		body: z.output<typeof createAddressBody>,
	): Promise<AddressView> {
		requireAccountType(user, 'BUYER'); // delivery addresses are for buyers (D-082)
		const districtId = await this.districtForPoint(body.lat, body.lng);
		return this.prisma.$transaction(async (tx) => {
			const count = await tx.address.count({ where: { ...ownedBy(user), deletedAt: null } });
			if (count >= MAX_ADDRESSES) {
				throw AppError.unprocessable(
					'ADDRESS_LIMIT',
					`You can save up to ${MAX_ADDRESSES} addresses.`,
				);
			}
			const makeDefault = body.isDefault === true || count === 0;
			if (makeDefault)
				await tx.address.updateMany({
					where: { ...ownedBy(user), isDefault: true },
					data: { isDefault: false },
				});
			const row = await tx.address.create({
				data: {
					userId: user.id,
					districtId,
					label: body.label,
					landmarkText: body.landmarkText,
					areaName: body.areaName,
					lat: body.lat,
					lng: body.lng,
					contactPhone: body.contactPhone,
					isDefault: makeDefault,
				},
				include: withDistrict,
			});
			return toView(row);
		});
	}

	async updateAddress(
		user: AuthUser,
		id: string,
		body: z.output<typeof updateAddressBody>,
	): Promise<AddressView> {
		const existing = foundOr404(
			await this.prisma.address.findFirst({ where: { id, ...ownedBy(user), deletedAt: null } }),
			'ADDRESS_NOT_FOUND',
		);
		const districtId =
			body.lat !== undefined && body.lng !== undefined
				? await this.districtForPoint(body.lat, body.lng)
				: existing.districtId;
		return this.prisma.$transaction(async (tx) => {
			if (body.isDefault) {
				await tx.address.updateMany({
					where: { ...ownedBy(user), isDefault: true, NOT: { id } },
					data: { isDefault: false },
				});
			}
			const row = await tx.address.update({
				where: { id: existing.id },
				data: {
					label: body.label,
					landmarkText: body.landmarkText,
					areaName: body.areaName,
					lat: body.lat,
					lng: body.lng,
					districtId,
					contactPhone: body.contactPhone,
					isDefault: body.isDefault,
				},
				include: withDistrict,
			});
			return toView(row);
		});
	}

	/** Soft delete (orders keep their own address snapshot). The newest remaining becomes default. */
	async deleteAddress(user: AuthUser, id: string): Promise<void> {
		const existing = foundOr404(
			await this.prisma.address.findFirst({ where: { id, ...ownedBy(user), deletedAt: null } }),
			'ADDRESS_NOT_FOUND',
		);
		await this.prisma.$transaction(async (tx) => {
			await tx.address.update({
				where: { id: existing.id },
				data: { deletedAt: new Date(), isDefault: false },
			});
			if (existing.isDefault) {
				const next = await tx.address.findFirst({
					where: { ...ownedBy(user), deletedAt: null },
					orderBy: { createdAt: 'desc' },
				});
				if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
			}
		});
	}

	/**
	 * DEV ONLY (DEV_ANY_LOCATION=true, refused in production by env validation): a point outside
	 * every service area is treated as inside the largest live one, so the owner can test from
	 * anywhere. Distances (delivery range, rider radius, 200 m drop check) still use the real points.
	 */
	private async devAnywhere(db: Db) {
		if (!this.env.DEV_ANY_LOCATION || this.env.NODE_ENV === 'production') return undefined;
		const rows = await db.$queryRaw<
			{
				area_id: string;
				area_name: string;
				area_name_ur: string | null;
				district_id: string;
				name_en: string;
				name_ur: string;
			}[]
		>`
			SELECT sa.id AS area_id, sa.name AS area_name, sa.name_ur AS area_name_ur,
			       d.id AS district_id, d.name_en, d.name_ur
			FROM service_areas sa
			JOIN districts d ON d.id = sa.district_id
			WHERE sa.is_active AND d.is_live
			ORDER BY ST_Area(sa.boundary) DESC
			LIMIT 1`;
		return rows[0];
	}

	private async districtForPoint(lat: number, lng: number): Promise<string> {
		const place = await this.resolve(lat, lng);
		if (!place.district) {
			throw AppError.unprocessable(
				'OUTSIDE_SERVICE_AREA',
				'QareebGo does not deliver to this location yet.',
			);
		}
		return place.district.id;
	}
}
