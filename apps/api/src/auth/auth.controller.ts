import { Controller, Get, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	authTokens,
	deleteAccountBody,
	type DeleteAccountBody,
	meResponse,
	authResponse,
	changePasswordBody,
	loginBody,
	recoveryCodeResponse,
	refreshBody,
	registerBody,
	resetPasswordBody,
	updateDeviceBody,
	updateMeBody,
	type DeviceInfo,
	type UpdateDeviceBody,
	type UpdateMeBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { ApiContract, ZBody } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth-context.js';
import { AuthService } from './auth.service.js';
import { ClientIp, CurrentUser, UserAgent } from './decorators.js';
import { Public } from './public.decorator.js';
import { SessionService } from './session.service.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { UsersService } from './users.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
	constructor(
		private readonly auth: AuthService,
		private readonly sessions: SessionService,
	) {}

	/**
	 * App builds from the SMS era still call these. Answer 426 (the old app shows its "update QareebGo"
	 * screen) instead of a confusing 404. No code is sent or checked.
	 */
	@Public()
	@Post(['otp/request', 'otp/verify'])
	@ApiContract({
		summary: 'Removed (D-089): always 426 UPGRADE_REQUIRED so old app builds ask to update',
		errors: { 426: 'UPGRADE_REQUIRED' },
	})
	smsEraLogin(): never {
		throw new AppError(
			426,
			'UPGRADE_REQUIRED',
			'Please update QareebGo from the Play Store to continue.',
			{ reason: 'SMS_LOGIN_REMOVED' },
		);
	}

	@Public()
	@Post('register')
	@HttpCode(201)
	@ApiContract({
		summary:
			'Create an account with phone number + password (no SMS). Returns a one-time recovery code',
		body: registerBody,
		response: authResponse,
		errors: {
			409: 'PHONE_TAKEN',
			403: 'ACCOUNT_BLOCKED (banned number)',
			429: 'Too many sign-ups from this network',
		},
	})
	register(
		@ZBody(registerBody) body: z.output<typeof registerBody>,
		@ClientIp() ip: string,
		@UserAgent() userAgent?: string,
	) {
		return this.auth.register(
			body.phone,
			body.password,
			body.accountType,
			body.device as DeviceInfo,
			{ ip, userAgent },
		);
	}

	@Public()
	@Post('login')
	@HttpCode(200)
	@ApiContract({
		summary: 'Log in with phone number + password',
		body: loginBody,
		response: authResponse,
		errors: {
			401: 'INVALID_CREDENTIALS (same for unknown number and wrong password)',
			409: 'ACCOUNT_TYPE_MISMATCH (details.registeredAs) — only after the password matched',
			429: 'LOGIN_LOCKED after 5 wrong passwords (15 min)',
		},
	})
	login(
		@ZBody(loginBody) body: z.output<typeof loginBody>,
		@ClientIp() ip: string,
		@UserAgent() userAgent?: string,
	) {
		return this.auth.login(
			body.phone,
			body.password,
			body.device as DeviceInfo,
			{ ip, userAgent },
			body.accountType,
		);
	}

	@Public()
	@Post('password/reset')
	@HttpCode(200)
	@ApiContract({
		summary:
			'Forgot password: recovery code (or staff reset code) + new password; logs out every other phone',
		body: resetPasswordBody,
		response: authResponse,
		errors: { 400: 'RESET_CODE_INVALID', 429: 'Too many tries' },
	})
	reset(
		@ZBody(resetPasswordBody) body: z.output<typeof resetPasswordBody>,
		@ClientIp() ip: string,
		@UserAgent() userAgent?: string,
	) {
		return this.auth.resetPassword(
			body.phone,
			body.code,
			body.newPassword,
			body.device as DeviceInfo,
			{ ip, userAgent },
		);
	}

	@Post('password')
	@HttpCode(200)
	@ApiBearerAuth()
	@ApiContract({
		summary: 'Change (or, for older accounts, set) the password; other phones are logged out',
		body: changePasswordBody,
		errors: { 401: 'Current password wrong' },
	})
	changePassword(
		@CurrentUser() user: AuthUser,
		@ZBody(changePasswordBody) body: z.output<typeof changePasswordBody>,
	) {
		return this.auth.changePassword(
			user.id,
			user.sessionId,
			body.currentPassword,
			body.newPassword,
		);
	}

	@Post('recovery-code')
	@HttpCode(200)
	@ApiBearerAuth()
	@ApiContract({
		summary: 'Make a new recovery code (needs the password); the old code stops working',
		body: z.object({ password: z.string().min(1).max(128) }).strict(),
		response: recoveryCodeResponse,
	})
	newRecoveryCode(
		@CurrentUser() user: AuthUser,
		@ZBody(z.object({ password: z.string().min(1).max(128) }).strict()) body: { password: string },
	) {
		return this.auth.newRecoveryCode(user.id, body.password);
	}

	@Public()
	@Post('refresh')
	@HttpCode(200)
	@ApiContract({
		summary: 'Swap the refresh token for a new pair (old token stops working)',
		body: refreshBody,
		response: authTokens,
		errors: { 401: 'REFRESH_INVALID, or REFRESH_REUSED (all sessions of this login revoked)' },
	})
	refresh(
		@ZBody(refreshBody) body: z.output<typeof refreshBody>,
		@ClientIp() ip: string,
		@UserAgent() ua?: string,
	) {
		return this.auth.refresh(body.refreshToken, { ip, userAgent: ua });
	}

	@Post('logout')
	@HttpCode(204)
	@ApiBearerAuth()
	@ApiContract({ summary: 'Log out this phone' })
	async logout(@CurrentUser() user: AuthUser) {
		await this.sessions.revoke(user.sessionId, 'logout');
	}

	@Post('logout-all')
	@HttpCode(204)
	@ApiBearerAuth()
	@ApiContract({ summary: 'Log out of every phone' })
	async logoutAll(@CurrentUser() user: AuthUser) {
		await this.sessions.revokeAllForUser(user.id, 'logout_all');
	}
}

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
	constructor(
		private readonly users: UsersService,
		private readonly prisma: PrismaService,
		private readonly deletion: AccountDeletionService,
	) {}

	@Post('delete')
	@HttpCode(204)
	@ApiContract({
		summary: 'Delete my account (personal data removed; order records kept anonymously)',
		body: deleteAccountBody,
		errors: {
			401: 'INVALID_CREDENTIALS (password wrong or missing)',
			409: 'ACCOUNT_HAS_ACTIVE_ORDERS / SHOP_HAS_ACTIVE_ORDERS / SHOP_OWES_QAREEBGO / RIDER_ON_JOB / RIDER_HOLDS_CASH',
		},
	})
	async remove(@CurrentUser() user: AuthUser, @ZBody(deleteAccountBody) body: DeleteAccountBody) {
		await this.deletion.delete(user.id, body.password);
	}

	@Get()
	@ApiContract({ summary: 'My account, roles and what I can do', response: meResponse })
	me(@CurrentUser() user: AuthUser) {
		return this.users.me(user.id);
	}

	@Patch()
	@ApiContract({ summary: 'Update my name or language', body: updateMeBody, response: meResponse })
	async update(@CurrentUser() user: AuthUser, @ZBody(updateMeBody) body: UpdateMeBody) {
		await this.prisma.user.update({
			where: { id: user.id },
			data: { fullName: body.fullName, preferredLang: body.preferredLang },
		});
		return this.users.me(user.id);
	}

	@Put('device')
	@HttpCode(204)
	@ApiContract({
		summary: 'Update this phone (push token, app version, language)',
		body: updateDeviceBody,
	})
	async device(@CurrentUser() user: AuthUser, @ZBody(updateDeviceBody) body: UpdateDeviceBody) {
		if (!user.deviceId) return;
		if (body.fcmToken) {
			// A push token belongs to one install; drop it from any other device row first.
			await this.prisma.device.updateMany({
				where: { fcmToken: body.fcmToken, NOT: { id: user.deviceId } },
				data: { fcmToken: null },
			});
		}
		await this.prisma.device.updateMany({
			where: { id: user.deviceId, userId: user.id },
			data: {
				fcmToken: body.fcmToken,
				appVersion: body.appVersion,
				locale: body.locale,
				lastSeenAt: new Date(),
			},
		});
	}
}
