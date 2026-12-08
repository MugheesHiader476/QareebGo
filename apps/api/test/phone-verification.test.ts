/**
 * Future phone-verification seam (D-089, docs/FUTURE_PHONE_VERIFICATION.md): with a fake provider,
 * only PhoneVerificationPolicy.markPhoneVerified sets the verified time + method; the policy requires
 * nothing while PHONE_VERIFICATION is off; the database refuses a method without a time.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	PhoneVerificationPolicy,
	PhoneVerificationProvider,
	type VerificationEvent,
} from '../src/auth/phone-verification.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { loginAs } from './helpers/cross-tenant.js';
import { resetDatabase } from './helpers/db.js';

class FakeWhatsAppProvider extends PhoneVerificationProvider {
	readonly method = 'WHATSAPP_OTP';
	async start() {
		return { challengeId: 'c1' };
	}
	async check(challengeId: string, code: string) {
		return challengeId === 'c1' && code === '424242' ? { phoneE164: '+923006660001' } : null;
	}
}

describe('future phone verification seam', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => resetDatabase(t.prisma, t.redis));

	it('policy is off for every event at launch', () => {
		const policy = t.app.get(PhoneVerificationPolicy);
		for (const event of [
			'REGISTER',
			'PHONE_CHANGE',
			'PASSWORD_RESET',
			'SENSITIVE_ACTION',
		] as VerificationEvent[])
			expect(policy.requiredFor(event), event).toBe(false);
	});

	it('a provider success marks the number verified with its method; a failure changes nothing', async () => {
		const user = await loginAs(t, '03006660001');
		const provider = new FakeWhatsAppProvider();
		const policy = t.app.get(PhoneVerificationPolicy);
		expect(await provider.check('c1', '000000')).toBeNull(); // fail closed
		let row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
		expect(row.phoneVerifiedAt).toBeNull();
		const ok = await provider.check('c1', '424242');
		expect(ok?.phoneE164).toBe(row.phoneE164);
		await policy.markPhoneVerified(t.prisma, user.userId, provider);
		row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
		expect(row.phoneVerifiedAt).not.toBeNull();
		expect(row.phoneVerificationMethod).toBe('WHATSAPP_OTP');
	});

	it('the database refuses a verification method without a verified time', async () => {
		const user = await loginAs(t, '03006660002');
		await expect(
			t.prisma.user.update({
				where: { id: user.userId },
				data: { phoneVerificationMethod: 'SMS_OTP', phoneVerifiedAt: null },
			}),
		).rejects.toThrow();
	});
});
