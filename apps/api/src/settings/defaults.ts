/**
 * Default values for `app_settings` (editable later by SUPER_ADMIN in the admin panel).
 * Source: docs/plan/05 (OTP, tiers), 08 (timers, dispatch), 13 (limits). Money in paisa.
 */
export const DEFAULT_APP_SETTINGS = {
	'auth.otp': {
		ttlSeconds: 300,
		maxAttempts: 5,
		resendAfterSeconds: 60,
		perPhonePer10Min: 3,
		perPhonePerDay: 10,
		perIpPerHour: 20,
		perDevicePerDay: 10,
	},
	'app.minVersion': { android: '0.1.0' },
	'order.timers': {
		shopResponseMinutes: 5,
		shopReminderMinutes: 2,
		packingGraceMinutes: 30,
		dispatchSearchMinutes: 15,
		pickupAlertMinutes: 20,
		waitAtDropMinutes: 10,
		disputeWindowHours: 24,
	},
	dispatch: {
		radiiKm: [3, 6, 10],
		offerTtlSeconds: 45,
		firstWaveSize: 5,
		laterWaveSize: 10,
		maxConcurrentJobs: 1,
	},
	'rider.tiers': {
		NEW: { maxParcelValuePaisa: 500_000, cashLimitPaisa: 1_000_000 },
		STANDARD: { maxParcelValuePaisa: 2_500_000, cashLimitPaisa: 3_000_000 },
		TRUSTED: { maxParcelValuePaisa: 15_000_000, cashLimitPaisa: 7_500_000 },
	},
	'order.limits': {
		maxOrderValuePaisa: 30_000_000,
		newBuyerCodLimitPaisa: 1_000_000,
		newBuyerOrderCount: 3,
		maxLines: 50,
	},
	finance: {
		secondApprovalAbovePaisa: 5_000_000,
		payoutAccountChangeHoldHours: 48,
	},
	/**
	 * Where shops pay their weekly bill (D-074). Empty until the owner sets it in app_settings —
	 * the app then shows "contact QareebGo" instead of an account number.
	 */
	'finance.collection': {
		method: '' as '' | 'EASYPAISA' | 'JAZZCASH' | 'BANK' | 'OFFICE',
		accountTitle: '',
		accountNumber: '',
		note: '',
	},
	/** Weekly shop bills: days to pay; auto-pause of unpaid shops is OFF (0) until the owner decides. */
	'finance.bills': { dueDays: 7, autoPauseOverdueDays: 0 },
	llm: { dailyBudgetPaisa: 50_000, perShopPerHour: 60 },
	/** Staff alert email (D-117): no recipients = no email (set them in app_settings; panel editor in Group 4). */
	'alerts.email': { recipients: [] as string[], maxPerHour: 20 },
} as const;

export type AppSettingKey = keyof typeof DEFAULT_APP_SETTINGS;
