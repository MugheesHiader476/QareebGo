import { Controller, Get, HttpCode, Module, Post, Req } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminLoginBody,
	adminLoginResponse,
	adminMe,
	adminRefreshBody,
	adminSession,
	adminTotpBody,
	auditLogPage,
	auditLogQuery,
	type AdminTotpBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AuthModule } from '../auth/auth.module.js';
import { AdminOnly, ClientIp, CurrentAdmin, UserAgent } from '../auth/decorators.js';
import { Public } from '../auth/public.decorator.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { ApiContract, ZBody, ZQuery } from '../common/zod.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AuditInterceptor } from './audit.interceptor.js';
import { AuditService } from './audit.service.js';

type Req = { id?: string };

@ApiTags('admin-auth')
@Controller('admin/auth')
export class AdminAuthController {
	constructor(
		private readonly auth: AdminAuthService,
		private readonly rateLimit: RateLimitService,
	) {}

	@Public()
	@Post('login')
	@HttpCode(200)
	@ApiContract({
		summary: 'Staff step 1: email + password',
		body: adminLoginBody,
		response: adminLoginResponse,
		errors: { 401: 'ADMIN_LOGIN_INVALID', 429: 'ADMIN_LOCKED or too many attempts' },
	})
	async login(
		@ZBody(adminLoginBody) body: z.output<typeof adminLoginBody>,
		@ClientIp() ip: string,
		@UserAgent() ua: string | undefined,
		@Req() req: Req,
	) {
		await this.rateLimit.consume(`admin-login:ip:${ip}`, 20, 900);
		return this.auth.login(body.email, body.password, { ip, userAgent: ua, requestId: req.id });
	}

	@Public()
	@Post('totp')
	@HttpCode(200)
	@ApiContract({
		summary: 'Staff step 2: 6-digit authenticator code → session',
		body: adminTotpBody,
		response: adminSession,
		errors: { 401: 'TOTP_INVALID / TOTP_REUSED / CHALLENGE_INVALID' },
	})
	async totp(
		@ZBody(adminTotpBody) body: AdminTotpBody,
		@ClientIp() ip: string,
		@UserAgent() ua: string | undefined,
		@Req() req: Req,
	) {
		await this.rateLimit.consume(`admin-totp:ip:${ip}`, 30, 900);
		return this.auth.completeTotp(body.challengeToken, body.code, {
			ip,
			userAgent: ua,
			requestId: req.id,
		});
	}

	@Public()
	@Post('refresh')
	@HttpCode(200)
	@ApiContract({
		summary: 'Renew the staff session (rotating refresh token)',
		body: adminRefreshBody,
		response: adminSession,
	})
	refresh(
		@ZBody(adminRefreshBody) body: z.output<typeof adminRefreshBody>,
		@ClientIp() ip: string,
		@UserAgent() ua: string | undefined,
		@Req() req: Req,
	) {
		return this.auth.refresh(body.refreshToken, { ip, userAgent: ua, requestId: req.id });
	}

	@AdminOnly()
	@Post('logout')
	@HttpCode(204)
	@ApiBearerAuth()
	@ApiContract({ summary: 'End the staff session' })
	async logout(@CurrentAdmin() admin: AuthAdmin, @ClientIp() ip: string, @Req() req: Req) {
		await this.auth.logout(admin.id, admin.sessionId, { ip, requestId: req.id });
	}
}

@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
	constructor(
		private readonly auth: AdminAuthService,
		private readonly audit: AuditService,
	) {}

	@AdminOnly()
	@Get('me')
	@ApiContract({ summary: 'The logged-in staff member and their permissions', response: adminMe })
	me(@CurrentAdmin() admin: AuthAdmin) {
		return this.auth.me(admin.id);
	}

	@AdminOnly('audit.view')
	@Get('audit-logs')
	@ApiContract({ summary: 'Audit log, newest first', query: auditLogQuery, response: auditLogPage })
	auditLogs(@ZQuery(auditLogQuery) query: z.output<typeof auditLogQuery>) {
		return this.audit.list(query);
	}
}

@Module({
	imports: [AuthModule],
	controllers: [AdminAuthController, AdminController],
	providers: [
		AdminAuthService,
		AuditService,
		{ provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
	],
	exports: [AuditService],
})
export class AdminModule {}
