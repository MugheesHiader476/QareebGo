/**
 * Catalog (docs/plan/06 §2 Catalog & Admin/Catalog, 07): category tree, master products,
 * category suggestion, and the staff catalog tools.
 */
import { Controller, Delete, Get, HttpCode, Module, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminCategoryList,
	adminCategoryView,
	adminMasterProductPage,
	adminMasterProductQuery,
	adminMasterProductView,
	approveCandidateBody,
	categoryTreeQuery,
	categoryTreeResponse,
	createCategoryBody,
	createKeywordBody,
	createMasterProductBody,
	keywordCandidatePage,
	keywordCandidateQuery,
	keywordList,
	keywordView,
	masterProductImportBody,
	masterProductImportResult,
	masterProductPage,
	masterProductQuery,
	suggestCategoryBody,
	suggestCategoryResponse,
	updateCategoryBody,
	updateMasterProductBody,
} from '@qareebgo/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { Public } from '../auth/public.decorator.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { requireActiveShop } from '../shops/shop-access.js';
import { AdminCatalogService } from './admin-catalog.service.js';
import { CatalogService, TREE_CACHE_SECONDS } from './catalog.service.js';
import { CategoryIndexService } from './category-index.service.js';
import { AnthropicCategoryLlm, CategoryLlm } from './llm/category-llm.js';
import { SuggestService } from './suggest.service.js';

@ApiTags('catalog')
@Controller()
export class CatalogController {
	constructor(
		private readonly catalog: CatalogService,
		private readonly suggester: SuggestService,
		private readonly prisma: PrismaService,
	) {}

	@Public()
	@Get('categories')
	@ApiContract({
		summary:
			'Category tree (flat, parents first) with live product counts for a district; supports ETag',
		query: categoryTreeQuery,
		response: categoryTreeResponse,
	})
	async categories(
		@ZQuery(categoryTreeQuery) query: z.output<typeof categoryTreeQuery>,
		@Req() req: Request,
		@Res() res: Response,
	) {
		const { body, etag } = await this.catalog.treeJson(query.districtId);
		res.setHeader('ETag', etag);
		res.setHeader('Cache-Control', `public, max-age=${TREE_CACHE_SECONDS}`);
		if (req.headers['if-none-match'] === etag) {
			res.status(304).end();
			return;
		}
		res.type('application/json').send(body);
	}

	@ApiBearerAuth()
	@Get('catalog/master-products')
	@ApiContract({
		summary: 'Ready-made catalog items to start a product from (search, barcode or category)',
		query: masterProductQuery,
		response: masterProductPage,
	})
	masterProducts(@ZQuery(masterProductQuery) query: z.output<typeof masterProductQuery>) {
		return this.catalog.searchMasterProducts(query);
	}

	@ApiBearerAuth()
	@Post('catalog/suggest-category')
	@HttpCode(200)
	@ApiContract({
		summary: 'Top 3 category suggestions for a product name (approved shops only)',
		body: suggestCategoryBody,
		response: suggestCategoryResponse,
		errors: { 403: 'SHOP_NOT_ACTIVE', 404: 'SHOP_NOT_FOUND' },
	})
	async suggest(
		@CurrentUser() user: AuthUser,
		@ZBody(suggestCategoryBody) body: z.output<typeof suggestCategoryBody>,
	) {
		const shop = await requireActiveShop(this.prisma, user);
		return this.suggester.suggest(shop.id, body);
	}
}

@ApiTags('admin-catalog')
@ApiBearerAuth()
@Controller('admin')
export class AdminCatalogController {
	constructor(private readonly admin: AdminCatalogService) {}

	@AdminOnly('catalog.manage')
	@Get('categories')
	@ApiContract({
		summary: 'Every category, including switched-off ones',
		response: adminCategoryList,
	})
	async categories() {
		return { items: await this.admin.listCategories() };
	}

	@AdminOnly('catalog.manage')
	@Post('categories')
	@Audit('category.create', 'category')
	@ApiContract({
		summary: 'Add a category',
		body: createCategoryBody,
		response: adminCategoryView,
		status: 201,
	})
	createCategory(@ZBody(createCategoryBody) body: z.output<typeof createCategoryBody>) {
		return this.admin.createCategory(body);
	}

	@AdminOnly('catalog.manage')
	@Patch('categories/:id')
	@Audit('category.update', 'category')
	@ApiContract({
		summary: 'Edit a category or switch it on/off (categories are never deleted)',
		params: { id: 'Category id' },
		body: updateCategoryBody,
		response: adminCategoryView,
	})
	updateCategory(
		@ZParam('id', z.uuid()) id: string,
		@ZBody(updateCategoryBody) body: z.output<typeof updateCategoryBody>,
	) {
		return this.admin.updateCategory(id, body);
	}

	@AdminOnly('catalog.manage')
	@Get('categories/:id/keywords')
	@ApiContract({
		summary: 'Search words of a category',
		params: { id: 'Category id' },
		response: keywordList,
	})
	async keywords(@ZParam('id', z.uuid()) id: string) {
		return { items: await this.admin.listKeywords(id) };
	}

	@AdminOnly('catalog.manage')
	@Post('category-keywords')
	@Audit('category.keyword.add', 'category_keyword')
	@ApiContract({
		summary: 'Add a search word',
		body: createKeywordBody,
		response: keywordView,
		status: 201,
	})
	addKeyword(@ZBody(createKeywordBody) body: z.output<typeof createKeywordBody>) {
		return this.admin.addKeyword(body);
	}

	@AdminOnly('catalog.manage')
	@Delete('category-keywords/:id')
	@HttpCode(204)
	@Audit('category.keyword.remove', 'category_keyword')
	@ApiContract({ summary: 'Remove a search word', params: { id: 'Keyword id' } })
	async removeKeyword(@ZParam('id', z.uuid()) id: string) {
		await this.admin.removeKeyword(id);
	}

	@AdminOnly('catalog.manage')
	@Get('keyword-candidates')
	@ApiContract({
		summary: 'Learning loop: words shopkeepers used for a category they chose',
		query: keywordCandidateQuery,
		response: keywordCandidatePage,
	})
	candidates(@ZQuery(keywordCandidateQuery) query: z.output<typeof keywordCandidateQuery>) {
		return this.admin.listCandidates(query);
	}

	@AdminOnly('catalog.manage')
	@Post('keyword-candidates/:id/approve')
	@HttpCode(200)
	@Audit('category.keyword.approve', 'keyword_candidate')
	@ApiContract({
		summary: 'Approve a suggested search word',
		params: { id: 'Candidate id' },
		body: approveCandidateBody,
		response: keywordView,
	})
	approve(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(approveCandidateBody) body: z.output<typeof approveCandidateBody>,
	) {
		return this.admin.approveCandidate(id, admin.id, body);
	}

	@AdminOnly('catalog.manage')
	@Post('keyword-candidates/:id/reject')
	@HttpCode(204)
	@Audit('category.keyword.reject', 'keyword_candidate')
	@ApiContract({ summary: 'Reject a suggested search word', params: { id: 'Candidate id' } })
	async reject(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		await this.admin.rejectCandidate(id, admin.id);
	}

	@AdminOnly('catalog.manage')
	@Get('master-products')
	@ApiContract({
		summary: 'Master catalog',
		query: adminMasterProductQuery,
		response: adminMasterProductPage,
	})
	masterProducts(@ZQuery(adminMasterProductQuery) query: z.output<typeof adminMasterProductQuery>) {
		return this.admin.listMasterProducts(query);
	}

	@AdminOnly('catalog.manage')
	@Post('master-products')
	@Audit('master_product.create', 'master_product')
	@ApiContract({
		summary: 'Add a master catalog item',
		body: createMasterProductBody,
		response: adminMasterProductView,
		status: 201,
	})
	createMaster(@ZBody(createMasterProductBody) body: z.output<typeof createMasterProductBody>) {
		return this.admin.createMasterProduct(body);
	}

	@AdminOnly('catalog.manage')
	@Patch('master-products/:id')
	@Audit('master_product.update', 'master_product')
	@ApiContract({
		summary: 'Edit a master catalog item',
		params: { id: 'Master product id' },
		body: updateMasterProductBody,
		response: adminMasterProductView,
	})
	updateMaster(
		@ZParam('id', z.uuid()) id: string,
		@ZBody(updateMasterProductBody) body: z.output<typeof updateMasterProductBody>,
	) {
		return this.admin.updateMasterProduct(id, body);
	}

	@AdminOnly('catalog.manage')
	@Post('master-products/import')
	@HttpCode(200)
	@Audit('master_product.import', 'master_product')
	@ApiContract({
		summary: 'Import up to 200 CSV rows (created or updated by barcode / name)',
		body: masterProductImportBody,
		response: masterProductImportResult,
	})
	importMaster(
		@ZBody(masterProductImportBody) body: z.output<typeof masterProductImportBody>,
		@ZQuery(z.object({ firstRow: z.coerce.number().int().min(1).default(2) }))
		query: { firstRow: number },
	) {
		return this.admin.importMasterProducts(body.rows, query.firstRow);
	}
}

@Module({
	controllers: [CatalogController, AdminCatalogController],
	providers: [
		CatalogService,
		CategoryIndexService,
		SuggestService,
		AdminCatalogService,
		{ provide: CategoryLlm, useClass: AnthropicCategoryLlm },
	],
	exports: [CatalogService, CategoryIndexService, SuggestService],
})
export class CatalogModule {}
