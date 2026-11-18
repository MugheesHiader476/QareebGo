/** Shop products (task 2.7) and staff product moderation (task 2.9). */
import { Controller, Delete, Get, HttpCode, Module, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	bulkStockBody,
	bulkStockResponse,
	createProductBody,
	productView,
	recategoriseProductBody,
	rejectProductBody,
	reviewQueuePage,
	reviewQueueQuery,
	shopProductPage,
	shopProductQuery,
	updateProductBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { ProductsService } from './products.service.js';

@ApiTags('shop-products')
@ApiBearerAuth()
@Controller('shop/products')
export class ShopProductsController {
	constructor(private readonly products: ProductsService) {}

	@Get()
	@ApiContract({
		summary: 'My shop’s products',
		query: shopProductQuery,
		response: shopProductPage,
	})
	list(
		@CurrentUser() user: AuthUser,
		@ZQuery(shopProductQuery) query: z.output<typeof shopProductQuery>,
	) {
		return this.products.list(user, query);
	}

	@Get(':id')
	@ApiContract({
		summary: 'One of my products',
		params: { id: 'Product id' },
		response: productView,
	})
	get(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		return this.products.get(user, id);
	}

	@Post()
	@ApiContract({
		summary: 'Add a product (ACTIVE, or PENDING_REVIEW in restricted categories)',
		body: createProductBody,
		response: productView,
		status: 201,
		errors: { 403: 'SHOP_NOT_ACTIVE', 422: 'PROHIBITED_ITEM or CATEGORY_INVALID' },
	})
	create(
		@CurrentUser() user: AuthUser,
		@ZBody(createProductBody) body: z.output<typeof createProductBody>,
	) {
		return this.products.create(user, body);
	}

	@Patch(':id')
	@ApiContract({
		summary: 'Change price, stock, details, photos; hide or show',
		params: { id: 'Product id' },
		body: updateProductBody,
		response: productView,
	})
	update(
		@CurrentUser() user: AuthUser,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(updateProductBody) body: z.output<typeof updateProductBody>,
	) {
		return this.products.update(user, id, body);
	}

	@Post('bulk-stock')
	@HttpCode(200)
	@ApiContract({
		summary: 'Quick in-stock switches for many products',
		body: bulkStockBody,
		response: bulkStockResponse,
	})
	bulkStock(
		@CurrentUser() user: AuthUser,
		@ZBody(bulkStockBody) body: z.output<typeof bulkStockBody>,
	) {
		return this.products.bulkStock(user, body.items);
	}

	@Delete(':id')
	@HttpCode(204)
	@ApiContract({ summary: 'Remove (archive) a product', params: { id: 'Product id' } })
	async archive(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		await this.products.archive(user, id);
	}
}

@ApiTags('admin-products')
@ApiBearerAuth()
@Controller('admin/products')
export class AdminProductsController {
	constructor(private readonly products: ProductsService) {}

	@AdminOnly('catalog.manage')
	@Get('review-queue')
	@ApiContract({
		summary: 'Products waiting for review, or flagged (unusual price)',
		query: reviewQueueQuery,
		response: reviewQueuePage,
	})
	queue(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(reviewQueueQuery) query: z.output<typeof reviewQueueQuery>,
	) {
		return this.products.reviewQueue(admin.districtIds, query);
	}

	@AdminOnly('catalog.manage')
	@Post(':id/approve')
	@HttpCode(200)
	@Audit('product.approve', 'product')
	@ApiContract({
		summary: 'Approve a pending product or clear a flag',
		params: { id: 'Product id' },
		response: productView,
	})
	approve(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		return this.products.approve(admin.districtIds, id);
	}

	@AdminOnly('catalog.manage')
	@Post(':id/reject')
	@HttpCode(200)
	@Audit('product.reject', 'product')
	@ApiContract({
		summary: 'Reject with a note the shopkeeper sees',
		params: { id: 'Product id' },
		body: rejectProductBody,
		response: productView,
	})
	reject(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(rejectProductBody) body: z.output<typeof rejectProductBody>,
	) {
		return this.products.reject(admin.districtIds, id, body.note);
	}

	@AdminOnly('catalog.manage')
	@Post(':id/recategorise')
	@HttpCode(200)
	@Audit('product.recategorise', 'product')
	@ApiContract({
		summary: 'Move to the right category (teaches the suggester)',
		params: { id: 'Product id' },
		body: recategoriseProductBody,
		response: productView,
	})
	recategorise(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(recategoriseProductBody) body: z.output<typeof recategoriseProductBody>,
	) {
		return this.products.recategorise(admin.districtIds, id, body.categoryId);
	}
}

@Module({
	imports: [CatalogModule],
	controllers: [ShopProductsController, AdminProductsController],
	providers: [ProductsService],
})
export class ProductsModule {}
