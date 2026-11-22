/** Buyer browsing & search (task 3.1): all public, cached, distance-aware. */
import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
	homeQuery,
	homeResponse,
	pointQuery,
	productDetail,
	productListPage,
	productListQuery,
	searchSuggestQuery,
	searchSuggestResponse,
	shopDetail,
	shopListPage,
	shopListQuery,
} from '@qareebgo/shared';
import { z } from 'zod';
import { ClientIp } from '../auth/decorators.js';
import { Public } from '../auth/public.decorator.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ApiContract, ZParam, ZQuery } from '../common/zod.js';
import { GeoModule } from '../geo/geo.module.js';
import { BrowseService } from './browse.service.js';

@ApiTags('browse')
@Controller()
export class BrowseController {
	constructor(
		private readonly browse: BrowseService,
		private readonly rateLimit: RateLimitService,
	) {}

	@Public()
	@Get('home')
	@ApiContract({
		summary: 'Home screen: nearby shops (open first) and popular products',
		query: homeQuery,
		response: homeResponse,
	})
	home(@ZQuery(homeQuery) q: z.output<typeof homeQuery>) {
		return this.browse.home(q);
	}

	@Public()
	@Get('shops')
	@ApiContract({
		summary: 'Shops that deliver to this point, open first',
		query: shopListQuery,
		response: shopListPage,
	})
	shops(@ZQuery(shopListQuery) q: z.output<typeof shopListQuery>) {
		return this.browse.shops(q);
	}

	@Public()
	@Get('shops/:id')
	@ApiContract({
		summary: 'Shop page: hours, open now, categories',
		params: { id: 'Shop id' },
		query: pointQuery,
		response: shopDetail,
	})
	shop(@ZParam('id', z.uuid()) id: string, @ZQuery(pointQuery) q: z.output<typeof pointQuery>) {
		return this.browse.shopDetail(id, q);
	}

	@Public()
	@Get('products')
	@ApiContract({
		summary: 'Products from open shops nearby (category, shop, text, sort)',
		query: productListQuery,
		response: productListPage,
	})
	async products(
		@ZQuery(productListQuery) q: z.output<typeof productListQuery>,
		@ClientIp() ip: string,
	) {
		// Text search is the expensive path: limit per IP (13 §2 "stricter on search").
		if (q.q) await this.rateLimit.consume(`search:ip:${ip}`, 120, 60);
		return this.browse.products(q);
	}

	@Public()
	@Get('products/:id')
	@ApiContract({
		summary: 'Product detail with photos and similar items',
		params: { id: 'Product id' },
		query: pointQuery,
		response: productDetail,
	})
	product(@ZParam('id', z.uuid()) id: string, @ZQuery(pointQuery) q: z.output<typeof pointQuery>) {
		return this.browse.productDetail(id, q);
	}

	@Public()
	@Get('search/suggest')
	@ApiContract({
		summary: 'Instant search: products, categories and shops',
		query: searchSuggestQuery,
		response: searchSuggestResponse,
	})
	async suggest(
		@ZQuery(searchSuggestQuery) q: z.output<typeof searchSuggestQuery>,
		@ClientIp() ip: string,
	) {
		await this.rateLimit.consume(`search:ip:${ip}`, 120, 60);
		return this.browse.suggest(q, q.q);
	}
}

@Module({
	imports: [CatalogModule, GeoModule],
	controllers: [BrowseController],
	providers: [BrowseService],
	exports: [BrowseService],
})
export class BrowseModule {}
