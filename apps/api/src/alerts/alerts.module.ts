/**
 * Staff alerts module (D-117): the alert service, alert email and the panel bell endpoints.
 * Orders, delivery, notifications and money import it to raise alerts in their own transactions.
 */
import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { adminAlertList } from '@qareebgo/shared';
import { z } from 'zod';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin } from '../auth/decorators.js';
import { ApiContract, ZParam } from '../common/zod.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { ConsoleMailProvider, MailProvider, mailProviderFor } from './mail.provider.js';
import { StaffAlertsService } from './staff-alerts.service.js';

@ApiTags('admin-alerts')
@ApiBearerAuth()
@Controller('admin/alerts')
export class AdminAlertsController {
	constructor(private readonly alerts: StaffAlertsService) {}

	@AdminOnly('orders.view')
	@Get()
	@ApiContract({
		summary:
			'Open staff alerts for the panel bell (district-scoped; money-check alerts for all-district staff)',
		response: adminAlertList,
	})
	list(@CurrentAdmin() admin: AuthAdmin) {
		return this.alerts.list(admin);
	}

	@AdminOnly('orders.manage')
	@Post(':id/resolve')
	@HttpCode(204)
	@Audit('alert.resolve', 'staff_alert')
	@ApiContract({
		summary: 'Mark an alert as handled',
		params: { id: 'Alert id' },
		errors: { 404: 'ALERT_NOT_FOUND' },
	})
	async resolve(@CurrentAdmin() admin: AuthAdmin, @ZParam('id', z.uuid()) id: string) {
		await this.alerts.resolve(admin, id);
	}
}

@Module({
	controllers: [AdminAlertsController],
	providers: [
		StaffAlertsService,
		ConsoleMailProvider,
		{
			provide: MailProvider,
			inject: [ENV, ConsoleMailProvider],
			useFactory: (env: Env, consoleMail: ConsoleMailProvider) => mailProviderFor(env, consoleMail),
		},
	],
	exports: [StaffAlertsService, ConsoleMailProvider],
})
export class AlertsModule {}
