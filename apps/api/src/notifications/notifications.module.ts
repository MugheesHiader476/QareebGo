/** Notifications (task 3.5): inbox API, push fan-out from domain events, ack re-ring. */
import { AlertsModule } from '../alerts/alerts.module.js';
import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ackBody, notificationPage, orderListQuery, testRingResponse } from '@qareebgo/shared';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { CurrentUser } from '../auth/decorators.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OrdersModule } from '../orders/orders.module.js';
import { NotificationsService } from './notifications.service.js';
import { OrderEventsHandler } from './order-events.handler.js';
import { ConsolePushProvider, FcmPushProvider, PushProvider } from './push.provider.js';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
	constructor(private readonly notifications: NotificationsService) {}

	@Get()
	@ApiContract({
		summary: 'My inbox, newest first, with the unread count',
		query: orderListQuery,
		response: notificationPage,
	})
	list(@CurrentUser() user: AuthUser, @ZQuery(orderListQuery) q: z.output<typeof orderListQuery>) {
		return this.notifications.list(user, q);
	}

	@Post('ack')
	@HttpCode(204)
	@ApiContract({
		summary: 'The phone showed this push (stops the second ring and staff alert)',
		body: ackBody,
	})
	async ack(@CurrentUser() user: AuthUser, @ZBody(ackBody) body: z.output<typeof ackBody>) {
		await this.notifications.ack(user, body.notificationId);
	}

	@Post('test-ring')
	@HttpCode(200)
	@ApiContract({
		summary: 'Battery-saver guide: ring my own phones once to prove alerts get through (D-096)',
		response: testRingResponse,
		errors: { 429: 'RATE_LIMITED' },
	})
	testRing(@CurrentUser() user: AuthUser) {
		return this.notifications.testRing(user);
	}

	@Post('read-all')
	@HttpCode(204)
	@ApiContract({ summary: 'Mark everything read' })
	async readAll(@CurrentUser() user: AuthUser) {
		await this.notifications.markRead(user);
	}

	@Post(':id/read')
	@HttpCode(204)
	@ApiContract({ summary: 'Mark one notification read', params: { id: 'Notification id' } })
	async read(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		await this.notifications.markRead(user, id);
	}
}

@Module({
	imports: [OrdersModule, AlertsModule],
	controllers: [NotificationsController],
	providers: [
		NotificationsService,
		OrderEventsHandler,
		ConsolePushProvider,
		{
			provide: PushProvider,
			inject: [ENV, ConsolePushProvider],
			useFactory: (env: Env, consolePush: ConsolePushProvider) =>
				env.PUSH_PROVIDER === 'fcm' ? new FcmPushProvider(env) : consolePush,
		},
	],
	exports: [NotificationsService, ConsolePushProvider],
})
export class NotificationsModule {}
