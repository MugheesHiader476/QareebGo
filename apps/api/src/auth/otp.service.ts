/**
 * One-time login codes (docs/plan/05 §1).
 *
 *  - 6 digits, single use, valid 5 minutes, max 5 wrong tries, then the code is destroyed.
 *  - Only a keyed hash (HMAC) of the code is stored, compared in constant time.
 *  - Limits: per phone (3 / 10 min, 10 / day), per IP (20 / hour), "resend" wait 60 s,
 *    and a daily SMS budget that stops SMS-pumping fraud from costing money.
 *  - Allow-listed test numbers get a fixed code OUTSIDE production only (env validation blocks it in prod).
 */
import { Injectable, Logger } from '@nestjs/common';
import { maskPhone, OTP_LENGTH } from '@qareebgo/shared';
import { v7 as uuidv7 } from 'uuid';
import { AppError } from '../common/app-error.js';
import { hmac, randomDigits, safeEqual } from '../common/crypto.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { SmsProvider } from '../notifications/sms.provider.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';

type StoredOtp = { phone: string; codeHash: string; attempts: number };

const otpKey = (requestId: string) => `otp:req:${requestId}`;
const resendKey = (phone: string) => `otp:resend:${phone}`;

@Injectable()
export class OtpService {
	private readonly logger = new Logger('Otp');

	constructor(
		@InjectEnv() private readonly env: Env,
		private readonly redis: RedisService,
		private readonly rateLimit: RateLimitService,
		private readonly settings: SettingsService,
		private readonly sms: SmsProvider,
		private readonly prisma: PrismaService,
	) {}

	async request(
		phone: string,
		ip: string,
	): Promise<{ requestId: string; resendAfterSec: number; expiresInSec: number }> {
		const cfg = await this.settings.get('auth.otp');

		const banned = await this.prisma.bannedIdentity.findFirst({ where: { phoneE164: phone } });
		if (banned)
			throw AppError.forbidden(
				'ACCOUNT_BLOCKED',
				'This number cannot use QareebGo. Please contact support.',
			);

		const waiting = await this.redis.client.ttl(resendKey(phone));
		if (waiting > 0) {
			throw new AppError(
				429,
				'OTP_RESEND_TOO_SOON',
				`Please wait ${waiting} seconds before asking for a new code.`,
				{
					retryAfterSeconds: waiting,
				},
				{ 'Retry-After': String(waiting) },
			);
		}
		await this.rateLimit.consume(`otp:ip:${ip}`, cfg.perIpPerHour, 3600);
		await this.rateLimit.consume(`otp:phone10m:${phone}`, cfg.perPhonePer10Min, 600);
		await this.rateLimit.consume(`otp:phoneday:${phone}`, cfg.perPhonePerDay, 86_400);

		const fixed = this.devFixedCode(phone);
		if (!fixed) await this.chargeSmsBudget();

		const code = fixed ?? randomDigits(OTP_LENGTH);
		const requestId = uuidv7();
		const stored: StoredOtp = { phone, codeHash: this.hash(requestId, code), attempts: 0 };
		await this.redis.client
			.multi()
			.set(otpKey(requestId), JSON.stringify(stored), 'EX', cfg.ttlSeconds)
			.set(resendKey(phone), '1', 'EX', cfg.resendAfterSeconds)
			.exec();

		if (!fixed) {
			await this.sms.send(
				phone,
				`QareebGo code: ${code}. Valid ${Math.round(cfg.ttlSeconds / 60)} minutes. Never share it.`,
			);
		} else {
			this.logger.warn(
				`Test number ${maskPhone(phone)} uses the fixed development code (no SMS sent)`,
			);
		}
		return { requestId, resendAfterSec: cfg.resendAfterSeconds, expiresInSec: cfg.ttlSeconds };
	}

	/** Returns the verified phone number, or throws. A correct code can be used only once. */
	async verify(requestId: string, code: string): Promise<string> {
		const cfg = await this.settings.get('auth.otp');
		const key = otpKey(requestId);
		const raw = await this.redis.client.get(key);
		if (!raw)
			throw AppError.badRequest('OTP_EXPIRED', 'This code has expired. Please ask for a new one.');
		const stored = JSON.parse(raw) as StoredOtp;

		if (stored.attempts >= cfg.maxAttempts) {
			await this.redis.client.del(key);
			throw new AppError(429, 'OTP_LOCKED', 'Too many wrong codes. Please ask for a new code.');
		}
		if (
			!safeEqual(
				Buffer.from(stored.codeHash, 'base64'),
				Buffer.from(this.hash(requestId, code), 'base64'),
			)
		) {
			const attempts = stored.attempts + 1;
			const ttl = await this.redis.client.ttl(key);
			if (attempts >= cfg.maxAttempts) {
				await this.redis.client.del(key);
				throw new AppError(429, 'OTP_LOCKED', 'Too many wrong codes. Please ask for a new code.');
			}
			await this.redis.client.set(
				key,
				JSON.stringify({ ...stored, attempts }),
				'EX',
				Math.max(ttl, 1),
			);
			throw AppError.badRequest('OTP_INVALID', 'Wrong code. Please check the SMS and try again.', {
				attemptsLeft: cfg.maxAttempts - attempts,
			});
		}
		// Single use: delete atomically; if someone else consumed it first, treat as expired.
		const deleted = await this.redis.client.del(key);
		if (deleted !== 1)
			throw AppError.badRequest('OTP_EXPIRED', 'This code has expired. Please ask for a new one.');
		return stored.phone;
	}

	private hash(requestId: string, code: string): string {
		return Buffer.from(hmac(this.env.OTP_HMAC_SECRET, `${requestId}:${code}`)).toString('base64');
	}

	private devFixedCode(phone: string): string | undefined {
		if (this.env.NODE_ENV === 'production' || !this.env.DEV_FIXED_OTP) return undefined;
		return this.env.DEV_OTP_ALLOWLIST.includes(phone) ? this.env.DEV_FIXED_OTP : undefined;
	}

	/** Global daily SMS cap — circuit breaker against SMS-pumping fraud (docs/plan/05 §1). */
	private async chargeSmsBudget(): Promise<void> {
		const day = new Date().toISOString().slice(0, 10);
		const key = `sms:budget:${day}`;
		const used = await this.redis.client.incr(key);
		if (used === 1) await this.redis.client.expire(key, 2 * 86_400);
		if (used > this.env.SMS_DAILY_BUDGET) {
			this.logger.error(
				{ used, budget: this.env.SMS_DAILY_BUDGET },
				'Daily SMS budget exhausted — OTP sending paused',
			);
			throw new AppError(
				503,
				'SMS_UNAVAILABLE',
				'We cannot send codes right now. Please try again later.',
			);
		}
	}
}
