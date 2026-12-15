/**
 * Staff alerts (D-114, D-117): the panel bell, resolving an alert, and the alert email setting.
 * Alert emails carry only the alert kind, the order number and a panel link — no names, phones,
 * addresses or CNIC (owner's rule).
 */
import { z } from 'zod';
import { StaffAlertKind } from '../enums';

/** Staff words for each alert kind (panel bell and email subject; English like the rest of the panel). */
export const STAFF_ALERT_TEXT: Record<StaffAlertKind, string> = {
	SHOP_OWNER_STOPPED: 'Shop owner blocked — finish this order by hand',
	RIDER_STOPPED_WITH_PARCEL: 'Rider stopped while holding the parcel',
	SHOP_NOT_ACKNOWLEDGED: 'Shop has not seen the new order — phone the shop',
	ORDER_STUCK: 'Order is stuck — it has not moved for too long',
	NO_RIDER_FOUND_AGAIN: 'No rider found a second time',
	DELIVERY_FAILED: 'Delivery failed — parcel coming back to the shop',
	RECONCILIATION_FAILED: 'Nightly money check found a problem',
};

export const adminAlertItem = z.object({
	id: z.uuid(),
	kind: StaffAlertKind.schema,
	/** Null for alerts that are not about one order (money check). */
	orderId: z.uuid().nullable(),
	orderNo: z.string().nullable(),
	reconciliationRunId: z.uuid().nullable(),
	at: z.iso.datetime(),
	/** Whether this alert was emailed (false: no recipients set, or over the hourly cap). */
	emailed: z.boolean(),
});
export type AdminAlertItem = z.infer<typeof adminAlertItem>;

export const adminAlertList = z.object({
	open: z.number().int().min(0),
	items: z.array(adminAlertItem),
});
export type AdminAlertList = z.infer<typeof adminAlertList>;

/** `app_settings['alerts.email']`: who gets alert emails and how many per hour at most. */
export const alertEmailSettings = z
	.object({
		recipients: z.array(z.email()).max(20),
		maxPerHour: z.number().int().min(1).max(500),
	})
	.strict();
export type AlertEmailSettings = z.infer<typeof alertEmailSettings>;
