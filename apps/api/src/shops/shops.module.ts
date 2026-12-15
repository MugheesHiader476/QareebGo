/**
 * Shops: onboarding & KYC for owners (task 2.4) and the staff verification queue (task 2.5).
 * Product management lives in ProductsModule.
 */
import { Controller, Get, HttpCode, Module, Post, Patch, Put, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminAutoAcceptOffBody,
	adminAutoAcceptOffResponse,
	adminVerificationDetail,
	approveVerificationBody,
	attachDocumentBody,
	createShopBody,
	myShopResponse,
	needsInfoBody,
	rejectVerificationBody,
	shopSettingsBody,
	revealCnicResponse,
	updateOnboardingBody,
	verificationQueuePage,
	verificationQueueQuery,
	adminShopDetail,
	adminShopPage,
	adminShopQuery,
	adminShopStatusBody,
} from '@qareebgo/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AdminModule } from '../admin/admin.module.js';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, ClientIp, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { GeoModule } from '../geo/geo.module.js';
import { AdminShopsService } from './admin-shops.service.js';
import { OnboardingService } from './onboarding.service.js';
import { ShopReliabilityService } from './reliability.service.js';
import { VerificationAdminService } from './verification-admin.service.js';

@ApiTags('shop-onboarding')
@ApiBearerAuth()
@Controller('shop')
export class ShopOnboardingController {
	constructor(private readonly onboarding: OnboardingService) {}

	@Get()
	@ApiContract({ summary: 'My shop and its verification status', response: myShopResponse })
	myShop(@CurrentUser() user: AuthUser) {
		return this.onboarding.myShop(user);
	}

	@Patch()
	@ApiContract({
		summary: 'Shop settings: pause orders, working hours, delivery mode, minimum order, range',
		body: shopSettingsBody,
		response: myShopResponse,
	})
	settings(
		@CurrentUser() user: AuthUser,
		@ZBody(shopSettingsBody) body: z.output<typeof shopSettingsBody>,
	) {
		return this.onboarding.updateSettings(user, body);
	}

	@Post('onboarding')
	@ApiContract({
		summary: 'Start "Open your shop": shop details + GPS location at the shop',
		body: createShopBody,
		response: myShopResponse,
		status: 201,
		errors: { 409: 'SHOP_EXISTS', 422: 'OUTSIDE_SERVICE_AREA' },
	})
	create(
		@CurrentUser() user: AuthUser,
		@ZBody(createShopBody) body: z.output<typeof createShopBody>,
	) {
		return this.onboarding.create(user, body);
	}

	@Patch('onboarding')
	@ApiContract({
		summary: 'Update the application (only while DRAFT or NEEDS_INFO)',
		body: updateOnboardingBody,
		response: myShopResponse,
		errors: { 409: 'VERIFICATION_LOCKED' },
	})
	update(
		@CurrentUser() user: AuthUser,
		@ZBody(updateOnboardingBody) body: z.output<typeof updateOnboardingBody>,
	) {
		return this.onboarding.update(user, body);
	}

	@Put('onboarding/documents')
	@ApiContract({
		summary: 'Attach or replace a KYC photo (uploaded first with purpose KYC)',
		body: attachDocumentBody,
		response: myShopResponse,
	})
	attach(
		@CurrentUser() user: AuthUser,
		@ZBody(attachDocumentBody) body: z.output<typeof attachDocumentBody>,
	) {
		return this.onboarding.attachDocument(user, body);
	}

	@Post('onboarding/submit')
	@HttpCode(200)
	@ApiContract({
		summary: 'Send the application for review',
		response: myShopResponse,
		errors: {
			422: 'VERIFICATION_INCOMPLETE (details.missing), UNDERAGE, SHOP_PHOTO_LOCATION, OUTSIDE_SERVICE_AREA',
			403: 'CNIC_BLOCKED',
			409: 'CNIC_IN_USE or VERIFICATION_LOCKED',
		},
	})
	submit(@CurrentUser() user: AuthUser) {
		return this.onboarding.submit(user);
	}

	@Post('onboarding/reapply')
	@HttpCode(200)
	@ApiContract({
		summary: `Start a new application after a rejection (allowed after 7 days)`,
		response: myShopResponse,
		errors: { 409: 'REAPPLY_TOO_SOON (details.reapplyAfter) or NOT_REJECTED' },
	})
	reapply(@CurrentUser() user: AuthUser) {
		return this.onboarding.reapply(user);
	}
}

type ReqWithId = { id?: string };

@ApiTags('admin-verification')
@ApiBearerAuth()
@Controller('admin/verifications')
export class VerificationAdminController {
	constructor(private readonly verifications: VerificationAdminService) {}

	@AdminOnly('kyc.review')
	@Get()
	@ApiContract({
		summary: 'Shop verification queue (oldest first; default: waiting + in review)',
		query: verificationQueueQuery,
		response: verificationQueuePage,
	})
	queue(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(verificationQueueQuery) query: z.output<typeof verificationQueueQuery>,
	) {
		return this.verifications.queue(admin, query);
	}

	@AdminOnly('kyc.review')
	@Get(':id')
	@ApiContract({
		summary: 'Application detail with automatic checks',
		params: { id: 'Verification id' },
		response: adminVerificationDetail,
	})
	detail(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		return this.verifications.detail(admin, id);
	}

	@AdminOnly('kyc.review')
	@Post(':id/claim')
	@HttpCode(200)
	@Audit('kyc.claim', 'verification')
	@ApiContract({
		summary: 'Take this application (locks it for 30 minutes)',
		params: { id: 'Verification id' },
		response: adminVerificationDetail,
		errors: { 409: 'ALREADY_CLAIMED' },
	})
	claim(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		return this.verifications.claim(admin, id);
	}

	@AdminOnly('kyc.review')
	@Post(':id/approve')
	@HttpCode(200)
	@Audit('kyc.approve', 'verification')
	@ApiContract({
		summary: 'Approve (every checklist item ticked) → shop goes live',
		params: { id: 'Verification id' },
		body: approveVerificationBody,
		response: adminVerificationDetail,
		errors: { 409: 'CLAIM_REQUIRED / CNIC_IN_USE' },
	})
	approve(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(approveVerificationBody) body: z.output<typeof approveVerificationBody>,
	) {
		return this.verifications.approve(admin, id, body);
	}

	@AdminOnly('kyc.review')
	@Post(':id/reject')
	@HttpCode(200)
	@Audit('kyc.reject', 'verification')
	@ApiContract({
		summary: 'Reject with a reason (owner may re-apply after 7 days)',
		params: { id: 'Verification id' },
		body: rejectVerificationBody,
		response: adminVerificationDetail,
	})
	reject(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(rejectVerificationBody) body: z.output<typeof rejectVerificationBody>,
	) {
		return this.verifications.reject(admin, id, body);
	}

	@AdminOnly('kyc.review')
	@Post(':id/needs-info')
	@HttpCode(200)
	@Audit('kyc.needs_info', 'verification')
	@ApiContract({
		summary: 'Ask the owner to fix something',
		params: { id: 'Verification id' },
		body: needsInfoBody,
		response: adminVerificationDetail,
	})
	needsInfo(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(needsInfoBody) body: z.output<typeof needsInfoBody>,
	) {
		return this.verifications.needsInfo(admin, id, body);
	}

	@AdminOnly('kyc.documents.view')
	@Post(':id/reveal-cnic')
	@HttpCode(200)
	@Audit('kyc.cnic.reveal', 'verification')
	@ApiContract({
		summary: 'Show the full CNIC number (audited)',
		params: { id: 'Verification id' },
		response: revealCnicResponse,
	})
	reveal(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		return this.verifications.revealCnic(admin, id);
	}

	@AdminOnly('kyc.documents.view')
	@Get(':id/documents/:documentId/image')
	@ApiContract({
		summary: 'Watermarked KYC photo (JPEG); every view is audited',
		params: { id: 'Verification id', documentId: 'Document id' },
	})
	async image(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZParam('documentId', z.uuid()) documentId: string,
		@ClientIp() ip: string,
		@Req() req: ReqWithId,
		@Res() res: Response,
	) {
		const image = await this.verifications.documentImage(admin, id, documentId, {
			ip,
			requestId: req.id,
		});
		res.setHeader('Content-Type', 'image/jpeg');
		res.setHeader('Cache-Control', 'no-store');
		res.send(image);
	}
}

@ApiTags('admin-shops')
@ApiBearerAuth()
@Controller('admin/shops')
export class AdminShopsController {
	constructor(
		private readonly reliability: ShopReliabilityService,
		private readonly shops: AdminShopsService,
	) {}

	@AdminOnly('orders.view')
	@Get()
	@ApiContract({
		summary: 'Shops in the staff member’s districts (search by name or owner phone)',
		query: adminShopQuery,
		response: adminShopPage,
	})
	list(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminShopQuery) q: z.output<typeof adminShopQuery>,
	) {
		return this.shops.list(admin, q);
	}

	@AdminOnly('orders.view')
	@Get(':id')
	@ApiContract({
		summary: 'One shop: status and why, owner, reliability, bills, orders, reviews',
		params: { id: 'Shop id' },
		response: adminShopDetail,
		errors: { 404: 'SHOP_NOT_FOUND' },
	})
	detail(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		return this.shops.detail(admin, id);
	}

	@AdminOnly('users.suspend')
	@Post(':id/status')
	@HttpCode(200)
	@Audit('shop.status', 'shop')
	@ApiContract({
		summary: 'Pause or restore a shop (D-113); a staff pause stays until staff restore it',
		params: { id: 'Shop id' },
		body: adminShopStatusBody,
		response: adminShopDetail,
		errors: {
			404: 'SHOP_NOT_FOUND',
			409: 'SHOP_NOT_APPROVED | SHOP_ALREADY_PAUSED | SHOP_NOT_PAUSED | ACCOUNT_NOT_ACTIVE | SHOP_CHANGED',
		},
	})
	setStatus(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(adminShopStatusBody) body: z.output<typeof adminShopStatusBody>,
	) {
		return this.shops.setStatus(admin, id, body);
	}

	@AdminOnly('orders.manage')
	@Post(':id/auto-accept/off')
	@HttpCode(200)
	@Audit('shop.auto_accept_off', 'shop')
	@ApiContract({
		summary: 'Switch a shop’s auto-accept off (D-095); the owner is told',
		params: { id: 'Shop id' },
		body: adminAutoAcceptOffBody,
		response: adminAutoAcceptOffResponse,
		errors: { 404: 'SHOP_NOT_FOUND' },
	})
	autoAcceptOff(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(adminAutoAcceptOffBody) _body: z.output<typeof adminAutoAcceptOffBody>,
	) {
		return this.reliability.staffSwitchOff(id, admin.districtIds);
	}
}

@Module({
	imports: [AdminModule, GeoModule],
	controllers: [ShopOnboardingController, VerificationAdminController, AdminShopsController],
	providers: [
		OnboardingService,
		VerificationAdminService,
		ShopReliabilityService,
		AdminShopsService,
	],
	exports: [OnboardingService, ShopReliabilityService],
})
export class ShopsModule {}
