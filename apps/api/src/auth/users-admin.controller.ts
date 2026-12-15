/** Staff: account lookup, reset codes, suspend / ban (D-089). Every write is audit-logged. */
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminIssueResetCodeBody,
	adminResetCodeResponse,
	adminUserLookupQuery,
	adminUserStatusBody,
	adminUserView,
} from '@qareebgo/shared';
import { z } from 'zod';
import { Audit } from '../admin/audit.interceptor.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import type { AuthAdmin } from './auth-context.js';
import { AdminOnly, CurrentAdmin } from './decorators.js';
import { UsersAdminService } from './users-admin.service.js';

@ApiTags('admin-users')
@ApiBearerAuth()
@Controller('admin/users')
export class UsersAdminController {
	constructor(private readonly users: UsersAdminService) {}

	@AdminOnly('users.login_reset')
	@Get('lookup')
	@ApiContract({
		summary: 'Find an account by phone number (masked in the answer)',
		query: adminUserLookupQuery,
		response: adminUserView,
		errors: { 404: 'USER_NOT_FOUND' },
	})
	lookup(@ZQuery(adminUserLookupQuery) query: z.output<typeof adminUserLookupQuery>) {
		return this.users.lookup(query.phone);
	}

	@AdminOnly('users.login_reset')
	@Post(':id/reset-code')
	@HttpCode(200)
	@Audit('user.reset_code_issued', 'user')
	@ApiContract({
		summary:
			'After a recorded identity check: one-time reset code (30 min). The account’s phones are told at once',
		params: { id: 'User id' },
		body: adminIssueResetCodeBody,
		response: adminResetCodeResponse,
		errors: {
			400: 'IDENTITY_CHECK_UNAVAILABLE',
			403: 'OTHER check needs a super admin; ALL_DISTRICTS_ONLY for district-limited staff',
			409: 'ACCOUNT_NOT_ACTIVE',
			429: 'Too many codes',
		},
	})
	resetCode(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(adminIssueResetCodeBody) body: z.output<typeof adminIssueResetCodeBody>,
	) {
		return this.users.issueResetCode(admin, id, body);
	}

	@AdminOnly('users.suspend')
	@Post(':id/status')
	@HttpCode(200)
	@Audit('user.status', 'user')
	@ApiContract({
		summary: 'Suspend, ban (also blocks the number) or restore an account; logs out every phone',
		params: { id: 'User id' },
		body: adminUserStatusBody,
		response: adminUserView,
		errors: { 403: 'ALL_DISTRICTS_ONLY', 404: 'USER_NOT_FOUND' },
	})
	status(
		@CurrentAdmin() admin: AuthAdmin,
		@ZParam('id', z.uuid()) id: string,
		@ZBody(adminUserStatusBody) body: z.output<typeof adminUserStatusBody>,
	) {
		return this.users.setStatus(admin, id, body);
	}
}
