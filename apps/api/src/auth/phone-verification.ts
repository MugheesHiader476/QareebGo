/**
 * Phone ownership verification — the seam for a FUTURE provider (D-089,
 * docs/FUTURE_PHONE_VERIFICATION.md). Launch phase: no provider, no endpoints, policy `off`.
 *
 * Adding OTP / carrier / WhatsApp verification later means:
 *   1. implement PhoneVerificationProvider in its own adapter file,
 *   2. allow a new PHONE_VERIFICATION value in env.ts and bind the adapter here,
 *   3. add the verify endpoints/screens; on success call markPhoneVerified() — never anything else.
 * Core sign-in, accounts and business logic do not change.
 */
import { Injectable } from '@nestjs/common';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { Db } from '../prisma/prisma.service.js';

export type VerificationEvent = 'REGISTER' | 'PHONE_CHANGE' | 'PASSWORD_RESET' | 'SENSITIVE_ACTION';

/** A provider proves that a person controls a phone number. Implementations must fail closed. */
export abstract class PhoneVerificationProvider {
	abstract readonly method: string; // stored in users.phone_verification_method, e.g. 'SMS_OTP'
	abstract start(phoneE164: string): Promise<{ challengeId: string }>;
	abstract check(challengeId: string, code: string): Promise<{ phoneE164: string } | null>;
}

@Injectable()
export class PhoneVerificationPolicy {
	constructor(@InjectEnv() private readonly env: Env) {}

	/** Launch phase: verification is off for every event (env PHONE_VERIFICATION accepts only 'off'). */
	requiredFor(_event: VerificationEvent): boolean {
		return this.env.PHONE_VERIFICATION !== 'off';
	}

	/** The ONLY way an account becomes phone-verified: after a provider's successful check. */
	async markPhoneVerified(
		db: Db,
		userId: string,
		provider: PhoneVerificationProvider,
	): Promise<void> {
		await db.user.update({
			where: { id: userId },
			data: { phoneVerifiedAt: new Date(), phoneVerificationMethod: provider.method },
		});
	}
}
