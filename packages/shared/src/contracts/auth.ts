/**
 * Login and account contracts (docs/plan/05 §1, 06 §2 Auth).
 * The API validates requests with these schemas and the Android app builds requests and reads
 * responses with the SAME schemas, so both sides always agree.
 */
import { z } from 'zod';
import { Lang, Role, UserStatus } from '../enums';
import { pkMobileSchema } from '../schemas/common';

/**
 * Sign-in without SMS (D-089): phone number + password. The phone is a contact number and the
 * account key; it is NOT proof of ownership (that is `phoneVerified`, set only by real verification).
 */
const COMMON_PASSWORDS = new Set([
	'12345678',
	'123456789',
	'1234567890',
	'87654321',
	'11111111',
	'00000000',
	'12341234',
	'password',
	'password1',
	'qwerty123',
	'pakistan',
	'pakistan1',
	'qareebgo',
	'qareebgo1',
	'abcd1234',
	'iloveyou',
	'11223344',
	'12121212',
	'01234567',
]);
export const PASSWORD_MIN = 8;
export const passwordSchema = z
	.string()
	.min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
	.max(128, 'Password is too long')
	.refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), 'This password is too easy to guess')
	.refine((v) => new Set(v).size > 2, 'This password is too easy to guess');

/** One-time recovery code (shown once) or a staff-issued reset code; dashes and case ignored. */
export const resetCodeSchema = z
	.string()
	.transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
	.pipe(z.string().regex(/^[A-Z2-7]{10,20}$/, 'Check the code and try again'));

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

export const registerBody = z
	.object({
		phone: pkMobileSchema,
		password: passwordSchema,
		/** One phone number = one account type (D-082). */
		accountType: Role.schema,
		device: deviceInfo.default({ platform: 'android' }),
	})
	.strict();
export type RegisterBody = z.input<typeof registerBody>;

export const loginBody = z
	.object({
		phone: pkMobileSchema,
		password: z.string().min(1).max(128),
		/** The account the person expects; another type → 409 ACCOUNT_TYPE_MISMATCH (only after the password matched). */
		accountType: Role.schema.optional(),
		device: deviceInfo.default({ platform: 'android' }),
	})
	.strict();
export type LoginBody = z.input<typeof loginBody>;

export const changePasswordBody = z
	.object({
		/** Required when the account already has a password (accounts from the SMS era may not). */
		currentPassword: z.string().min(1).max(128).optional(),
		newPassword: passwordSchema,
	})
	.strict();
export type ChangePasswordBody = z.input<typeof changePasswordBody>;

export const resetPasswordBody = z
	.object({
		phone: pkMobileSchema,
		code: resetCodeSchema,
		newPassword: passwordSchema,
		device: deviceInfo.default({ platform: 'android' }),
	})
	.strict();
export type ResetPasswordBody = z.input<typeof resetPasswordBody>;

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
	/** True only after real ownership proof (SMS-era accounts); never set by typing a number. */
	phoneVerified: z.boolean(),
	/** False for accounts made by SMS OTP before passwords existed: the app asks them to set one. */
	hasPassword: z.boolean(),
	defaultAddressId: z.uuid().nullable(),
});
export type MeResponse = z.infer<typeof meResponse>;

export const authResponse = z.object({
	tokens: authTokens,
	user: meResponse,
	isNewUser: z.boolean(),
	/** Shown ONCE (sign-up, reset, new code): the person must save it to recover a forgotten password. */
	recoveryCode: z.string().optional(),
});
export type AuthResponse = z.infer<typeof authResponse>;

export const recoveryCodeResponse = z.object({ recoveryCode: z.string() });
export type RecoveryCodeResponse = z.infer<typeof recoveryCodeResponse>;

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
	'INVALID_CREDENTIALS',
	'LOGIN_LOCKED',
	'PHONE_TAKEN',
	'PASSWORD_WEAK',
	'RESET_CODE_INVALID',
	'ACCOUNT_TYPE_MISMATCH',
	'RATE_LIMITED',
	'ACCOUNT_BLOCKED',
	'REFRESH_INVALID',
	'REFRESH_REUSED',
	'UPGRADE_REQUIRED',
	'UNAUTHORIZED',
]);
export type AuthErrorCode = z.infer<typeof AuthErrorCode>;

/**
 * "Delete my account": the user types DELETE and their password (Play policy: in-app deletion;
 * audit R-01 — an unlocked phone alone must not be able to wipe the account). The password is
 * required whenever the account has one; only SMS-era accounts without a password may omit it.
 */
export const deleteAccountBody = z
	.object({
		confirm: z.literal('DELETE'),
		password: z.string().min(1).max(128).optional(),
	})
	.strict();
export type DeleteAccountBody = z.input<typeof deleteAccountBody>;
