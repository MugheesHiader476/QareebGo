import { Controller, Get, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	authTokens,
	deleteAccountBody,
	type DeleteAccountBody,
	meResponse,
	otpRequestBody,
	otpRequestResponse,
	otpVerifyBody,
	otpVerifyResponse,
	refreshBody,
	updateDeviceBody,
	updateMeBody,
	type OtpVerifyBody,
	type UpdateDeviceBody,
	type UpdateMeBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import { ApiContract, ZBody } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth-context.js';
import { AuthService } from './auth.service.js';
import { ClientIp, CurrentUser, UserAgent } from './decorators.js';
import { OtpService } from './otp.service.js';
import { Public } from './public.decorator.js';
import { SessionService } from './session.service.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { UsersService } from './users.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
	constructor(
		private readonly otp: OtpService,
		private readonly auth: AuthService,
		private readonly sessions: SessionService,
	) {}

	@Public()
	@Post('otp/request')
	@HttpCode(200)
	@ApiContract({
		summary: 'Send a 6-digit login code by SMS',
		body: otpRequestBody,
		response: otpRequestResponse,
		errors: { 429: 'Too many codes requested (Retry-After header)', 403: 'Number is blocked' },
	})
	request(@ZBody(otpRequestBody) body: z.output<typeof otpRequestBody>, @ClientIp() ip: string) {
		return this.otp.request(body.phone, ip);
	}

	@Public()
	@Post('otp/verify')
	@HttpCode(200)
	@ApiContract({
		summary: 'Check the code and log in (creates the account on first login)',
		body: otpVerifyBody,
		response: otpVerifyResponse,
		errors: {
			400: 'OTP_INVALID / OTP_EXPIRED',
			409: 'ACCOUNT_TYPE_MISMATCH (details.registeredAs) — the code stays valid',
			429: 'OTP_LOCKED after 5 wrong tries',
		},
	})
	verify(
		@ZBody(otpVerifyBody) body: z.output<typeof otpVerifyBody>,
		@ClientIp() ip: string,
		@UserAgent() userAgent?: string,
	) {
		return this.auth.verifyOtp(
			body.requestId,
			body.code,
			body.device as OtpVerifyBody['device'] & object,
			{
				ip,
				userAgent,
			},
			body.accountType,
		);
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
			409: 'ACCOUNT_HAS_ACTIVE_ORDERS / SHOP_HAS_ACTIVE_ORDERS / SHOP_OWES_QAREEBGO / RIDER_ON_JOB / RIDER_HOLDS_CASH',
		},
	})
	async remove(@CurrentUser() user: AuthUser, @ZBody(deleteAccountBody) _body: DeleteAccountBody) {
		await this.deletion.delete(user.id);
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
