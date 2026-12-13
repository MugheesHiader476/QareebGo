/** Admin KPI dashboard (doc 18 §2.6, D-097): read-only numbers for the pilot. */
import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { kpiQuery, kpiRefreshResponse, kpiResponse, kpiShopsResponse } from '@qareebgo/shared';
import type { z } from 'zod';
import { AdminModule } from '../admin/admin.module.js';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AdminOnly, CurrentAdmin } from '../auth/decorators.js';
import { ApiContract, ZQuery } from '../common/zod.js';
import { KpiService } from './kpi.service.js';

@ApiTags('admin-kpi')
@ApiBearerAuth()
@Controller('admin/kpi')
export class KpiController {
	constructor(private readonly kpi: KpiService) {}

	@AdminOnly('orders.manage')
	@Get()
	@ApiContract({
		summary: 'Daily pilot numbers (Pakistan days, by order placed time), newest first',
		query: kpiQuery,
		response: kpiResponse,
	})
	report(@CurrentAdmin() admin: AuthAdmin, @ZQuery(kpiQuery) q: z.output<typeof kpiQuery>) {
		return this.kpi.report({ ...q, scope: admin.districtIds });
	}

	@AdminOnly('orders.manage')
	@Get('shops')
	@ApiContract({
		summary: 'Per shop: missed / dropped orders, acceptance, holiday and auto-accept (live)',
		query: kpiQuery,
		response: kpiShopsResponse,
	})
	shops(@CurrentAdmin() admin: AuthAdmin, @ZQuery(kpiQuery) q: z.output<typeof kpiQuery>) {
		return this.kpi.shops({ ...q, scope: admin.districtIds });
	}

	@AdminOnly('orders.manage')
	@Post('refresh')
	@HttpCode(200)
	@Audit('kpi.refresh')
	@ApiContract({
		summary: 'Rebuild the last 31 days now (otherwise hourly)',
		response: kpiRefreshResponse,
	})
	async refresh() {
		return { daysRebuilt: await this.kpi.rollupRecent() };
	}
}

@Module({
	imports: [AdminModule],
	controllers: [KpiController],
	providers: [KpiService],
	exports: [KpiService],
})
export class KpiModule {}
