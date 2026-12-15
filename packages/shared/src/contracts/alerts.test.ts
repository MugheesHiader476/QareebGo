import { describe, expect, it } from 'vitest';
import { StaffAlertKind } from '../enums';
import { alertEmailSettings, STAFF_ALERT_TEXT } from './alerts';

describe('staff alert contracts (D-117)', () => {
	it('every alert kind has staff words', () => {
		for (const kind of StaffAlertKind.values)
			expect(STAFF_ALERT_TEXT[kind].length).toBeGreaterThan(5);
	});

	it('alerts.email accepts email addresses and a positive hourly cap only', () => {
		expect(alertEmailSettings.parse({ recipients: [], maxPerHour: 20 })).toEqual({
			recipients: [],
			maxPerHour: 20,
		});
		expect(
			alertEmailSettings.safeParse({ recipients: ['not-an-email'], maxPerHour: 20 }).success,
		).toBe(false);
		expect(alertEmailSettings.safeParse({ recipients: [], maxPerHour: 0 }).success).toBe(false);
		expect(alertEmailSettings.safeParse({ recipients: [], maxPerHour: 5, cc: [] }).success).toBe(
			false,
		);
	});
});
