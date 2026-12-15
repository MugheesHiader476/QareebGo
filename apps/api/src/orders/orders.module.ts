/**
 * Checkout & orders (tasks 3.3, 3.4, 3.8): buyer checkout and orders, shop order handling,
 * staff orders board. Timers (shop response, completion) are registered by OrdersService.
 */
import { AlertsModule } from '../alerts/alerts.module.js';
import { Controller, Get, Headers, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
	acceptOrderBody,
	adminCancelOrderBody,
	adminOrderCounts,
	adminOrderDetail,
	adminOrderPage,
	adminOrderQuery,
	buyerCancelBody,
	deliveredBody,
	failedBody,
	idempotencyKeySchema,
	orderListPage,
	shopAgainView,
	orderListQuery,
	orderView,
	placeOrderBody,
	quoteBody,
	quoteResponse,
	rejectOrderBody,
	shopCancelBody,
	shopOrderPage,
	shopOrderQuery,
	shopOrderView,
} from '@qareebgo/shared';
import { z } from 'zod';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AppError } from '../common/app-error.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { MoneyTrailService } from '../money/money-trail.service.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { OrdersService } from './orders.service.js';
import { PricingService } from './pricing.service.js';

const id = () => ZParam('id', z.uuid());

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class OrdersController {
	constructor(private readonly orders: OrdersService) {}

	@Post('checkout/quote')
	@HttpCode(200)
	@ApiContract({
		summary: 'Price a basket on the server (valid 10 minutes)',
		body: quoteBody,
		response: quoteResponse,
	})
	quote(@CurrentUser() user: AuthUser, @ZBody(quoteBody) body: z.output<typeof quoteBody>) {
		return this.orders.quote(user, body);
	}

	@Post('orders')
	@ApiHeader({
		name: 'Idempotency-Key',
		required: true,
		description: 'Same key → same order (16–80 chars)',
	})
	@ApiContract({
		summary: 'Place a Cash-on-Delivery order from a quote',
		body: placeOrderBody,
		response: orderView,
		status: 201,
		errors: {
			409: 'QUOTE_EXPIRED / QUOTE_CHANGED / OUT_OF_STOCK / ORDER_NOT_ALLOWED / REQUEST_IN_PROGRESS',
			422: 'IDEMPOTENCY_KEY_REUSED',
		},
	})
	place(
		@CurrentUser() user: AuthUser,
		@Headers('idempotency-key') key: string | undefined,
		@ZBody(placeOrderBody) body: z.output<typeof placeOrderBody>,
	) {
		const parsed = idempotencyKeySchema.safeParse(key);
		if (!parsed.success)
			throw AppError.badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header.');
		return this.orders.place(user, parsed.data, body);
	}

	@Get('orders')
	@ApiContract({
		summary: 'My orders, newest first',
		query: orderListQuery,
		response: orderListPage,
	})
	list(@CurrentUser() user: AuthUser, @ZQuery(orderListQuery) q: z.output<typeof orderListQuery>) {
		return this.orders.buyerList(user, q);
	}

	/** Before `orders/:id`, so the path is not read as an order id. */
	@Get('orders/shop-again')
	@ApiContract({
		summary: 'My last delivered basket at today’s prices (Home → Shop again)',
		response: shopAgainView,
	})
	shopAgain(@CurrentUser() user: AuthUser) {
		return this.orders.shopAgain(user);
	}

	@Get('orders/:id')
	@ApiContract({
		summary: 'My order with timeline and delivery code',
		params: { id: 'Order id' },
		response: orderView,
	})
	get(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.orders.buyerView(user, orderId);
	}

	@Post('orders/:id/cancel')
	@HttpCode(200)
	@ApiContract({
		summary: 'Cancel (until the shop has packed it)',
		params: { id: 'Order id' },
		body: buyerCancelBody,
		response: orderView,
	})
	cancel(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(buyerCancelBody) body: z.output<typeof buyerCancelBody>,
	) {
		return this.orders.buyerCancel(user, orderId, body.reasonCode);
	}
}

@ApiTags('shop-orders')
@ApiBearerAuth()
@Controller('shop/orders')
export class ShopOrdersController {
	constructor(private readonly orders: OrdersService) {}

	@Get()
	@ApiContract({
		summary: 'My shop’s orders by tab',
		query: shopOrderQuery,
		response: shopOrderPage,
	})
	list(@CurrentUser() user: AuthUser, @ZQuery(shopOrderQuery) q: z.output<typeof shopOrderQuery>) {
		return this.orders.shopList(user, q);
	}

	@Get(':id')
	@ApiContract({
		summary: 'One order of my shop',
		params: { id: 'Order id' },
		response: shopOrderView,
	})
	get(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.orders.shopGet(user, orderId);
	}

	@Post(':id/accept')
	@HttpCode(200)
	@ApiContract({
		summary: 'Accept with packing time',
		params: { id: 'Order id' },
		body: acceptOrderBody,
		response: shopOrderView,
	})
	accept(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(acceptOrderBody) body: z.output<typeof acceptOrderBody>,
	) {
		return this.orders.shopAct(user, orderId, 'accept', body);
	}

	@Post(':id/reject')
	@HttpCode(200)
	@ApiContract({
		summary: 'Reject with a reason',
		params: { id: 'Order id' },
		body: rejectOrderBody,
		response: shopOrderView,
	})
	reject(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(rejectOrderBody) body: z.output<typeof rejectOrderBody>,
	) {
		return this.orders.shopAct(user, orderId, 'reject', body);
	}

	@Post(':id/ready')
	@HttpCode(200)
	@ApiContract({ summary: 'Packed and ready', params: { id: 'Order id' }, response: shopOrderView })
	ready(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.orders.shopAct(user, orderId, 'ready');
	}

	@Post(':id/cancel')
	@HttpCode(200)
	@ApiContract({
		summary: 'Cancel before packing (with a reason)',
		params: { id: 'Order id' },
		body: shopCancelBody,
		response: shopOrderView,
	})
	cancel(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(shopCancelBody) body: z.output<typeof shopCancelBody>,
	) {
		return this.orders.shopAct(user, orderId, 'cancel', body);
	}

	@Post(':id/self-deliver')
	@HttpCode(200)
	@ApiContract({
		summary: 'The shop delivers it itself',
		params: { id: 'Order id' },
		response: shopOrderView,
	})
	selfDeliver(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.orders.shopAct(user, orderId, 'self_deliver');
	}

	@Post(':id/delivered')
	@HttpCode(200)
	@ApiContract({
		summary: 'Delivered by the shop: enter the buyer’s 4-digit code',
		params: { id: 'Order id' },
		body: deliveredBody,
		response: shopOrderView,
		errors: { 422: 'CODE_INVALID', 429: 'CODE_LOCKED' },
	})
	delivered(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(deliveredBody) body: z.output<typeof deliveredBody>,
	) {
		return this.orders.shopDelivered(user, orderId, body.code);
	}

	@Post(':id/failed')
	@HttpCode(200)
	@ApiContract({
		summary: 'Delivery failed (buyer unreachable / refused)',
		params: { id: 'Order id' },
		body: failedBody,
		response: shopOrderView,
	})
	failed(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(failedBody) body: z.output<typeof failedBody>,
	) {
		return this.orders.shopAct(user, orderId, 'failed', body);
	}

	@Post(':id/returned')
	@HttpCode(200)
	@ApiContract({
		summary: 'Parcel is back at the shop',
		params: { id: 'Order id' },
		response: shopOrderView,
	})
	returned(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.orders.shopAct(user, orderId, 'returned');
	}
}

@ApiTags('admin-orders')
@ApiBearerAuth()
@Controller('admin/orders')
export class AdminOrdersController {
	constructor(private readonly admin: AdminOrdersService) {}

	@AdminOnly('orders.view')
	@Get('counts')
	@ApiContract({
		summary: 'Live board: orders per status + stuck',
		query: z.object({ districtId: z.uuid().optional() }).strict(),
		response: adminOrderCounts,
	})
	counts(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(z.object({ districtId: z.uuid().optional() }).strict()) q: { districtId?: string },
	) {
		return this.admin.counts(admin, q.districtId);
	}

	@AdminOnly('orders.view')
	@Get()
	@ApiContract({
		summary: 'Orders (filter by status, stuck, district)',
		query: adminOrderQuery,
		response: adminOrderPage,
	})
	list(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(adminOrderQuery) q: z.output<typeof adminOrderQuery>,
	) {
		return this.admin.list(admin, q);
	}

	@AdminOnly('orders.view')
	@Get(':id')
	@ApiContract({
		summary: 'Order detail with full timeline',
		params: { id: 'Order id' },
		response: adminOrderDetail,
	})
	detail(@CurrentAdmin() admin: AuthAdmin, @id() orderId: string) {
		return this.admin.detail(admin, orderId);
	}

	@AdminOnly('orders.manage')
	@Post(':id/cancel')
	@HttpCode(200)
	@Audit('order.cancel', 'order')
	@ApiContract({
		summary: 'Staff cancel (reason + note)',
		params: { id: 'Order id' },
		body: adminCancelOrderBody,
		response: adminOrderDetail,
	})
	cancel(
		@CurrentAdmin() admin: AuthAdmin,
		@id() orderId: string,
		@ZBody(adminCancelOrderBody) body: z.output<typeof adminCancelOrderBody>,
	) {
		return this.admin.cancel(admin, orderId, body);
	}
}

@Module({
	imports: [CatalogModule, AlertsModule],
	controllers: [OrdersController, ShopOrdersController, AdminOrdersController],
	// MoneyTrailService lives in money/ but is provided here: MoneyModule already imports this
	// module, and the staff order page needs it (D-100).
	providers: [OrdersService, PricingService, AdminOrdersService, MoneyTrailService],
	exports: [OrdersService, PricingService, MoneyTrailService],
})
export class OrdersModule {}
