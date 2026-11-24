/**
 * Login and account contracts (docs/plan/05 §1, 06 §2 Auth).
 * The API validates requests with these schemas and the Android app builds requests and reads
 * responses with the SAME schemas, so both sides always agree.
 */
import { z } from 'zod';
import { Lang, Role, UserStatus } from '../enums';
import { pkMobileSchema } from '../schemas/common';

export const OTP_LENGTH = 6;

export const otpRequestBody = z
	.object({
		phone: pkMobileSchema,
		purpose: z.literal('login').default('login'),
	})
	.strict();
export type OtpRequestBody = z.input<typeof otpRequestBody>;

export const otpRequestResponse = z.object({
	requestId: z.uuid(),
	/** Seconds before "Resend code" may be tapped. */
	resendAfterSec: z.number().int(),
	/** Seconds until the code stops working. */
	expiresInSec: z.number().int(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponse>;

export const devicePlatform = z.enum(['android', 'ios', 'web']);

export const deviceInfo = z
	.object({
		platform: devicePlatform.default('android'),
		appVersion: z.string().trim().max(20).optional(),
		fcmToken: z.string().trim().min(10).max(4096).optional(),
		locale: z.string().trim().max(10).optional(),
	})
	.strict();
export type DeviceInfo = z.input<typeof deviceInfo>;

export const otpVerifyBody = z
	.object({
		requestId: z.uuid(),
		code: z.string().regex(/^\d{6}$/, 'The code has 6 digits'),
		device: deviceInfo.default({ platform: 'android' }),
		/**
		 * Which account the person is logging in to (D-082). A new number is created as this type;
		 * an existing number of another type is refused (409 ACCOUNT_TYPE_MISMATCH) and the code
		 * stays valid, so the app can retry with the right type. Omitted = buyer for new numbers.
		 */
		accountType: Role.schema.optional(),
	})
	.strict();
export type OtpVerifyBody = z.input<typeof otpVerifyBody>;

export const authTokens = z.object({
	accessToken: z.string(),
	/** Seconds until the access token expires (refresh shortly before). */
	accessTokenExpiresIn: z.number().int(),
	refreshToken: z.string(),
	refreshTokenExpiresAt: z.iso.datetime(),
});
export type AuthTokens = z.infer<typeof authTokens>;

/** What the logged-in person may do right now (derived from roles + verification). */
export const Capability = z.enum([
	'buyer',
	'shop:onboarding',
	'shop:active',
	'rider:onboarding',
	'rider:active',
]);
export type Capability = z.infer<typeof Capability>;

export const meResponse = z.object({
	id: z.uuid(),
	phone: z.string(),
	fullName: z.string().nullable(),
	preferredLang: Lang.schema,
	status: UserStatus.schema,
	roles: z.array(Role.schema),
	/** The one kind of account this number is (D-082). */
	accountType: Role.schema,
	capabilities: z.array(Capability),
	/** True until the person has entered their name (onboarding step). */
	needsProfile: z.boolean(),
	defaultAddressId: z.uuid().nullable(),
});
export type MeResponse = z.infer<typeof meResponse>;

export const otpVerifyResponse = z.object({
	tokens: authTokens,
	user: meResponse,
	isNewUser: z.boolean(),
});
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponse>;

export const refreshBody = z.object({ refreshToken: z.string().min(20).max(200) }).strict();
export type RefreshBody = z.infer<typeof refreshBody>;

export const updateMeBody = z
	.object({
		fullName: z
			.string()
			.trim()
			.min(2, 'Name is too short')
			.max(60, 'Name is too long')
			.refine((v) => !/[<>{}]/.test(v), 'Name contains invalid characters')
			.optional(),
		preferredLang: Lang.schema.optional(),
	})
	.strict()
	.refine((v) => v.fullName !== undefined || v.preferredLang !== undefined, 'Nothing to update');
export type UpdateMeBody = z.input<typeof updateMeBody>;

export const updateDeviceBody = deviceInfo.omit({ platform: true }).strict();
export type UpdateDeviceBody = z.input<typeof updateDeviceBody>;

/** Machine codes the app shows friendly Urdu/English messages for. */
export const AuthErrorCode = z.enum([
	'OTP_EXPIRED',
	'OTP_INVALID',
	'OTP_LOCKED',
	'OTP_RESEND_TOO_SOON',
	'RATE_LIMITED',
	'SMS_UNAVAILABLE',
	'ACCOUNT_BLOCKED',
	'REFRESH_INVALID',
	'REFRESH_REUSED',
	'UPGRADE_REQUIRED',
	'UNAUTHORIZED',
]);
export type AuthErrorCode = z.infer<typeof AuthErrorCode>;

/** "Delete my account": the user types DELETE to confirm (Play policy: in-app deletion). */
export const deleteAccountBody = z.object({ confirm: z.literal('DELETE') }).strict();
export type DeleteAccountBody = z.input<typeof deleteAccountBody>;
