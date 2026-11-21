/**
 * Delivery (M4): rider onboarding, going online & location, dispatch waves and offers, job steps
 * with pickup/delivery/return codes and proof photos, shop "request rider", staff riders board,
 * manual assign / redispatch, delivery fee rules. Docs: 05 §4.2, 06 Rider, 08, 11.
 *
 * Rider routes check the rider's status in the DATABASE (not only the token), so a freshly
 * approved rider can work at once and a suspended one is stopped at once (05 §2.1).
 */
import { Controller, Get, Headers, HttpCode, Module, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
	activeJobResponse,
	adminAssignBody,
	adminRedispatchBody,
	adminRiderDetail,
	adminRiderPage,
	adminRiderQuery,
	adminRiderUpdateBody,
	adminStrikeBody,
	arrivedBody,
	attachRiderDocumentBody,
	availabilityBody,
	callLogBody,
	createRiderBody,
	declineBody,
	deliverBody,
	dropJobBody,
	feePreviewBody,
	feePreviewResponse,
	feeRulesQuery,
	feeRulesResponse,
	idempotencyKeySchema,
	locationBody,
	locationResponse,
	myRiderResponse,
	pickupBody,
	requestRiderBody,
	retryDispatchBody,
	returnedBody,
	riderEarningsView,
	riderFailBody,
	riderJobHistoryPage,
	riderJobsQuery,
	riderJobView,
	riderMapResponse,
	riderOffersResponse,
	saveFeeRuleBody,
	shopOrderView,
	updateRiderOnboardingBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import { AdminModule } from '../admin/admin.module.js';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { AppError } from '../common/app-error.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { GeoModule } from '../geo/geo.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { OrdersService } from '../orders/orders.service.js';
import { ShopsModule } from '../shops/shops.module.js';
import { AdminRidersService } from './admin-riders.service.js';
import { DeliveryEventsHandler } from './delivery-events.handler.js';
import { DeliveryViewsService } from './delivery-views.service.js';
import { DispatchService } from './dispatch.service.js';
import { JobsService } from './jobs.service.js';
import { RiderOnboardingService } from './rider-onboarding.service.js';

const id = () => ZParam('id', z.uuid());

@ApiTags('rider')
@ApiBearerAuth()
@Controller('rider')
export class RiderController {
	constructor(
		private readonly onboarding: RiderOnboardingService,
		private readonly jobs: JobsService,
	) {}

	@Get()
	@ApiContract({ summary: 'My rider profile and application', response: myRiderResponse })
	me(@CurrentUser() user: AuthUser) {
		return this.onboarding.me(user);
	}

	@Post('onboarding')
	@ApiContract({
		summary: '"Become a rider": vehicle + where you work',
		body: createRiderBody,
		response: myRiderResponse,
		status: 201,
		errors: { 409: 'RIDER_EXISTS', 422: 'OUTSIDE_SERVICE_AREA' },
	})
	create(
		@CurrentUser() user: AuthUser,
		@ZBody(createRiderBody) body: z.output<typeof createRiderBody>,
	) {
		return this.onboarding.create(user, body);
	}

	@Patch('onboarding')
	@ApiContract({
		summary: 'Vehicle, CNIC details, emergency contact',
		body: updateRiderOnboardingBody,
		response: myRiderResponse,
	})
	update(
		@CurrentUser() user: AuthUser,
		@ZBody(updateRiderOnboardingBody) body: z.output<typeof updateRiderOnboardingBody>,
	) {
		return this.onboarding.update(user, body);
	}

	@Put('onboarding/documents')
	@ApiContract({
		summary: 'Attach (or replace) one KYC photo (CNIC, selfie, licence, vehicle papers & photo)',
		body: attachRiderDocumentBody,
		response: myRiderResponse,
	})
	attach(
		@CurrentUser() user: AuthUser,
		@ZBody(attachRiderDocumentBody) body: z.output<typeof attachRiderDocumentBody>,
	) {
		return this.onboarding.attachDocument(user, body);
	}

	@Post('onboarding/submit')
	@HttpCode(200)
	@ApiContract({
		summary: 'Send the application for review',
		response: myRiderResponse,
		errors: { 422: 'VERIFICATION_INCOMPLETE / UNDERAGE', 403: 'CNIC_BLOCKED', 409: 'CNIC_IN_USE' },
	})
	submit(@CurrentUser() user: AuthUser) {
		return this.onboarding.submit(user);
	}

	@Post('onboarding/reapply')
	@HttpCode(200)
	@ApiContract({
		summary: 'Start again after a rejection (after 7 days)',
		response: myRiderResponse,
	})
	reapply(@CurrentUser() user: AuthUser) {
		return this.onboarding.reapply(user);
	}

	@Post('availability')
	@HttpCode(204)
	@ApiContract({
		summary: 'Go online / offline',
		body: availabilityBody,
		errors: { 422: 'NOT_APPROVED / CASH_LIMIT_EXCEEDED', 409: 'ON_JOB' },
	})
	async availability(
		@CurrentUser() user: AuthUser,
		@ZBody(availabilityBody) body: z.output<typeof availabilityBody>,
	) {
		await this.jobs.setAvailability(user, body.online);
	}

	@Post('location')
	@HttpCode(200)
	@ApiContract({
		summary: 'Batched GPS points (only while online or on a job)',
		body: locationBody,
		response: locationResponse,
		errors: { 409: 'NOT_ONLINE' },
	})
	location(
		@CurrentUser() user: AuthUser,
		@ZBody(locationBody) body: z.output<typeof locationBody>,
	) {
		return this.jobs.ingest(user, body);
	}

	@Get('offers')
	@ApiContract({
		summary: 'Open job offers (fallback when the live connection is down)',
		response: riderOffersResponse,
	})
	offers(@CurrentUser() user: AuthUser) {
		return this.jobs.offers(user);
	}

	@Get('jobs/active')
	@ApiContract({ summary: 'My current job, if any', response: activeJobResponse })
	active(@CurrentUser() user: AuthUser) {
		return this.jobs.activeJob(user);
	}

	@Get('jobs')
	@ApiContract({
		summary: 'Finished jobs, newest first',
		query: riderJobsQuery,
		response: riderJobHistoryPage,
	})
	history(
		@CurrentUser() user: AuthUser,
		@ZQuery(riderJobsQuery) q: z.output<typeof riderJobsQuery>,
	) {
		return this.jobs.history(user, q);
	}

	@Get('jobs/:id')
	@ApiContract({ summary: 'One of my jobs', params: { id: 'Delivery id' }, response: riderJobView })
	job(@CurrentUser() user: AuthUser, @id() deliveryId: string) {
		return this.jobs.job(user, deliveryId);
	}

	@Get('earnings')
	@ApiContract({ summary: 'Fees from delivered jobs; cash in hand', response: riderEarningsView })
	earnings(@CurrentUser() user: AuthUser) {
		return this.jobs.earnings(user);
	}
}

@ApiTags('rider')
@ApiBearerAuth()
@Controller('deliveries')
export class DeliveriesController {
	constructor(
		private readonly dispatch: DispatchService,
		private readonly jobs: JobsService,
	) {}

	@Post(':id/accept')
	@HttpCode(200)
	@ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Same key → same result' })
	@ApiContract({
		summary: 'Accept an offer — the first rider wins',
		params: { id: 'Delivery id' },
		response: riderJobView,
		errors: { 409: 'OFFER_TAKEN / RIDER_BUSY / NOT_ONLINE', 422: 'CASH_LIMIT_EXCEEDED' },
	})
	async accept(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@Headers('idempotency-key') key: string | undefined,
	) {
		if (!idempotencyKeySchema.safeParse(key).success)
			throw AppError.badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header.');
		await this.dispatch.accept(user, deliveryId);
		return this.jobs.job(user, deliveryId);
	}

	@Post(':id/decline')
	@HttpCode(204)
	@ApiContract({
		summary: 'Not this one (free — no penalty)',
		params: { id: 'Delivery id' },
		body: declineBody,
	})
	async decline(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(declineBody) _body: z.output<typeof declineBody>,
	) {
		await this.dispatch.decline(user, deliveryId);
	}

	@Post(':id/drop')
	@HttpCode(204)
	@ApiContract({
		summary: 'Give an accepted job back before pickup (penalty strike)',
		params: { id: 'Delivery id' },
		body: dropJobBody,
	})
	async drop(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(dropJobBody) body: z.output<typeof dropJobBody>,
	) {
		await this.dispatch.drop(user, deliveryId, body.reasonCode);
	}

	@Post(':id/arrived-pickup')
	@HttpCode(200)
	@ApiContract({
		summary: 'I am at the shop',
		params: { id: 'Delivery id' },
		body: arrivedBody,
		response: riderJobView,
	})
	arrivedPickup(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(arrivedBody) _b: z.output<typeof arrivedBody>,
	) {
		return this.jobs.arrivedPickup(user, deliveryId);
	}

	@Post(':id/pickup')
	@HttpCode(200)
	@ApiContract({
		summary: 'Picked up: shop’s pickup code + parcel photo',
		params: { id: 'Delivery id' },
		body: pickupBody,
		response: riderJobView,
		errors: { 409: 'NOT_PACKED', 422: 'CODE_INVALID', 429: 'CODE_LOCKED' },
	})
	pickup(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(pickupBody) body: z.output<typeof pickupBody>,
	) {
		return this.jobs.pickup(user, deliveryId, body);
	}

	@Post(':id/arrived-drop')
	@HttpCode(200)
	@ApiContract({
		summary: 'I am at the buyer (starts the wait timer)',
		params: { id: 'Delivery id' },
		body: arrivedBody,
		response: riderJobView,
	})
	arrivedDrop(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(arrivedBody) _b: z.output<typeof arrivedBody>,
	) {
		return this.jobs.arrivedDrop(user, deliveryId);
	}

	@Post(':id/deliver')
	@HttpCode(200)
	@ApiContract({
		summary: 'Delivered: buyer’s code + photo, at the buyer’s pin, cash if the shop asked',
		params: { id: 'Delivery id' },
		body: deliverBody,
		response: riderJobView,
		errors: { 422: 'CODE_INVALID / TOO_FAR_FROM_DROP / CASH_MISMATCH', 429: 'CODE_LOCKED' },
	})
	deliver(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(deliverBody) body: z.output<typeof deliverBody>,
	) {
		return this.jobs.deliver(user, deliveryId, body);
	}

	@Post(':id/fail')
	@HttpCode(200)
	@ApiContract({
		summary: 'Could not deliver → return to the shop',
		params: { id: 'Delivery id' },
		body: riderFailBody,
		response: riderJobView,
		errors: { 422: 'WAIT_FOR_BUYER' },
	})
	fail(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(riderFailBody) body: z.output<typeof riderFailBody>,
	) {
		return this.jobs.fail(user, deliveryId, body);
	}

	@Post(':id/returned')
	@HttpCode(200)
	@ApiContract({
		summary: 'Parcel back at the shop: shop’s return code',
		params: { id: 'Delivery id' },
		body: returnedBody,
		response: riderJobView,
	})
	returned(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(returnedBody) body: z.output<typeof returnedBody>,
	) {
		return this.jobs.returned(user, deliveryId, body);
	}

	@Post(':id/call-log')
	@HttpCode(204)
	@ApiContract({
		summary: 'Call button tapped (logged)',
		params: { id: 'Delivery id' },
		body: callLogBody,
	})
	async callLog(
		@CurrentUser() user: AuthUser,
		@id() deliveryId: string,
		@ZBody(callLogBody) body: z.output<typeof callLogBody>,
	) {
		await this.jobs.callLog(user, deliveryId, body.callee);
	}
}

@ApiTags('shop-orders')
@ApiBearerAuth()
@Controller('shop/orders')
export class ShopDispatchController {
	constructor(
		private readonly dispatch: DispatchService,
		private readonly orders: OrdersService,
	) {}

	@Post(':id/request-rider')
	@HttpCode(200)
	@ApiContract({
		summary: 'Request a rider with the parcel details (starts the search)',
		params: { id: 'Order id' },
		body: requestRiderBody,
		response: shopOrderView,
		errors: { 409: 'ORDER_NOT_ALLOWED / DELIVERY_EXISTS', 422: 'CASH_TOO_HIGH' },
	})
	async request(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(requestRiderBody) body: z.output<typeof requestRiderBody>,
	) {
		await this.dispatch.requestRider(user, orderId, body);
		return this.orders.shopGet(user, orderId);
	}

	@Post(':id/dispatch/retry')
	@HttpCode(200)
	@ApiContract({
		summary: 'No rider found → search again (optionally with a bonus)',
		params: { id: 'Order id' },
		body: retryDispatchBody,
		response: shopOrderView,
	})
	async retry(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(retryDispatchBody) body: z.output<typeof retryDispatchBody>,
	) {
		await this.dispatch.retry(user, orderId, body.bumpPaisa);
		return this.orders.shopGet(user, orderId);
	}

	@Post(':id/dispatch/cancel')
	@HttpCode(200)
	@ApiContract({
		summary: 'Stop looking for a rider',
		params: { id: 'Order id' },
		response: shopOrderView,
	})
	async cancel(@CurrentUser() user: AuthUser, @id() orderId: string) {
		await this.dispatch.cancelSearch(user, orderId);
		return this.orders.shopGet(user, orderId);
	}
}

@ApiTags('admin-riders')
@ApiBearerAuth()
@Controller('admin')
export class AdminDeliveryController {
	constructor(
		private readonly riders: AdminRidersService,
		private readonly dispatch: DispatchService,
	) {}

	@AdminOnly('orders.view')
	@Get('riders')
	@ApiContract({
		summary: 'Riders (filter by status / online)',
		query: adminRiderQuery,
		response: adminRiderPage,
	})
	list(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminRiderQuery) q: z.output<typeof adminRiderQuery>,
	) {
		return this.riders.list(admin, q);
	}

	@AdminOnly('orders.view')
	@Get('riders/map')
	@ApiContract({ summary: 'Online riders with a recent position', response: riderMapResponse })
	map(@CurrentAdmin() admin: AuthAdmin) {
		return this.riders.map(admin);
	}

	@AdminOnly('orders.view')
	@Get('riders/:id')
	@ApiContract({ summary: 'Rider detail', params: { id: 'Rider id' }, response: adminRiderDetail })
	detail(@CurrentAdmin() admin: AuthAdmin, @id() riderId: string) {
		return this.riders.detail(admin, riderId);
	}

	@AdminOnly('users.suspend')
	@Patch('riders/:id')
	@Audit('rider.update', 'rider_profile')
	@ApiContract({
		summary: 'Suspend / reactivate / ban, or change trust tier',
		params: { id: 'Rider id' },
		body: adminRiderUpdateBody,
		response: adminRiderDetail,
	})
	update(
		@CurrentAdmin() admin: AuthAdmin,
		@id() riderId: string,
		@ZBody(adminRiderUpdateBody) body: z.output<typeof adminRiderUpdateBody>,
	) {
		return this.riders.update(admin, riderId, body);
	}

	@AdminOnly('users.suspend')
	@Post('riders/:id/strikes')
	@HttpCode(200)
	@Audit('rider.strike', 'rider_profile')
	@ApiContract({
		summary: 'Give a penalty strike',
		params: { id: 'Rider id' },
		body: adminStrikeBody,
		response: adminRiderDetail,
	})
	async strike(
		@CurrentAdmin() admin: AuthAdmin,
		@id() riderId: string,
		@ZBody(adminStrikeBody) body: z.output<typeof adminStrikeBody>,
	) {
		await this.dispatch.adminStrike(admin, riderId, body.note);
		return this.riders.detail(admin, riderId);
	}

	@AdminOnly('orders.manage')
	@Post('deliveries/:id/assign')
	@HttpCode(204)
	@Audit('delivery.assign', 'delivery')
	@ApiContract({
		summary: 'Assign a rider by hand',
		params: { id: 'Delivery id' },
		body: adminAssignBody,
	})
	async assign(
		@CurrentAdmin() admin: AuthAdmin,
		@id() deliveryId: string,
		@ZBody(adminAssignBody) body: z.output<typeof adminAssignBody>,
	) {
		await this.dispatch.adminAssign(admin, deliveryId, body.riderId, body.reason);
	}

	@AdminOnly('orders.manage')
	@Post('deliveries/:id/redispatch')
	@HttpCode(204)
	@Audit('delivery.redispatch', 'delivery')
	@ApiContract({
		summary: 'Unassign the rider and search again',
		params: { id: 'Delivery id' },
		body: adminRedispatchBody,
	})
	async redispatch(
		@CurrentAdmin() admin: AuthAdmin,
		@id() deliveryId: string,
		@ZBody(adminRedispatchBody) body: z.output<typeof adminRedispatchBody>,
	) {
		await this.dispatch.adminRedispatch(admin, deliveryId, body.reason, body.bumpPaisa);
	}

	@AdminOnly('orders.view')
	@Get('fee-rules')
	@ApiContract({
		summary: 'Delivery prices in force for a district',
		query: feeRulesQuery,
		response: feeRulesResponse,
	})
	feeRules(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(feeRulesQuery) q: z.output<typeof feeRulesQuery>,
	) {
		return this.riders.feeRules(admin, q.districtId);
	}

	@AdminOnly('settings.manage')
	@Post('fee-rules')
	@HttpCode(200)
	@Audit('fee_rule.save', 'delivery_fee_rule')
	@ApiContract({
		summary: 'New prices for one vehicle (old rule is closed, never edited)',
		body: saveFeeRuleBody,
		response: feeRulesResponse,
	})
	saveFeeRule(
		@CurrentAdmin() admin: AuthAdmin,
		@ZBody(saveFeeRuleBody) body: z.output<typeof saveFeeRuleBody>,
	) {
		return this.riders.saveFeeRule(admin, body);
	}

	@AdminOnly('orders.view')
	@Post('fee-rules/preview')
	@HttpCode(200)
	@ApiContract({
		summary: 'Try prices on a distance (same formula as checkout)',
		body: feePreviewBody,
		response: feePreviewResponse,
	})
	preview(@ZBody(feePreviewBody) body: z.output<typeof feePreviewBody>) {
		return this.riders.preview(body);
	}
}

@Module({
	imports: [OrdersModule, ShopsModule, GeoModule, NotificationsModule, AdminModule],
	controllers: [
		RiderController,
		DeliveriesController,
		ShopDispatchController,
		AdminDeliveryController,
	],
	providers: [
		DispatchService,
		JobsService,
		RiderOnboardingService,
		DeliveryViewsService,
		AdminRidersService,
		DeliveryEventsHandler,
	],
	exports: [DispatchService],
})
export class DeliveryModule {}
