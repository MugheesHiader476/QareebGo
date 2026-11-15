import { Controller, Delete, Get, HttpCode, Module, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	addressList,
	addressView,
	createAddressBody,
	districtList,
	geoResolveQuery,
	geoResolveResponse,
	updateAddressBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { CurrentUser } from '../auth/decorators.js';
import { Public } from '../auth/public.decorator.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { GeoService } from './geo.service.js';

@ApiTags('geo')
@Controller()
export class GeoController {
	constructor(private readonly geo: GeoService) {}

	@Public()
	@Get('districts')
	@ApiContract({ summary: 'Districts where QareebGo is live', response: districtList })
	async districts() {
		return { items: await this.geo.liveDistricts() };
	}

	@Public()
	@Get('geo/resolve')
	@ApiContract({
		summary: 'Which district / service area contains a GPS point',
		query: geoResolveQuery,
		response: geoResolveResponse,
	})
	resolve(@ZQuery(geoResolveQuery) query: z.output<typeof geoResolveQuery>) {
		return this.geo.resolve(query.lat, query.lng);
	}
}

@ApiTags('addresses')
@ApiBearerAuth()
@Controller('me/addresses')
export class AddressesController {
	constructor(private readonly geo: GeoService) {}

	@Get()
	@ApiContract({ summary: 'My saved addresses (default first)', response: addressList })
	async list(@CurrentUser() user: AuthUser) {
		return { items: await this.geo.listAddresses(user) };
	}

	@Post()
	@ApiContract({
		summary: 'Save an address (GPS pin + landmark); the first one becomes default',
		body: createAddressBody,
		response: addressView,
		status: 201,
		errors: { 422: 'OUTSIDE_SERVICE_AREA or ADDRESS_LIMIT' },
	})
	create(
		@CurrentUser() user: AuthUser,
		@ZBody(createAddressBody) body: z.output<typeof createAddressBody>,
	) {
		return this.geo.createAddress(user, body);
	}

	@Patch(':id')
	@ApiContract({
		summary: 'Edit my address or make it default',
		params: { id: 'Address id' },
		body: updateAddressBody,
		response: addressView,
	})
	update(
		@CurrentUser() user: AuthUser,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(updateAddressBody) body: z.output<typeof updateAddressBody>,
	) {
		return this.geo.updateAddress(user, id, body);
	}

	@Delete(':id')
	@HttpCode(204)
	@ApiContract({ summary: 'Delete my address', params: { id: 'Address id' } })
	async remove(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		await this.geo.deleteAddress(user, id);
	}
}

@Module({
	controllers: [GeoController, AddressesController],
	providers: [GeoService],
	exports: [GeoService],
})
export class GeoModule {}
