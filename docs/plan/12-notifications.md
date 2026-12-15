# 12 — Notifications

`notifications` module consumes domain events (from the outbox) and fans out to
channels by a rules table. Templates are bilingual (`ur`, `en`) and chosen by the
recipient's `preferred_lang`. Every send is a BullMQ job with retries; failures are logged.

## 1. Channels

| Channel      | Use                                                                            | Notes                                                                                |
| ------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Push (FCM)   | Everything time-sensitive                                                      | data + notification payload; Android channel per type ([10](10-mobile-app-ux.md) §5) |
| Socket       | Live screen updates                                                            | hint only; clients refetch                                                           |
| ~~SMS~~      | **Removed (D-089).** QareebGo sends no SMS; push + inbox are the only channels | —                                                                                    |
| In-app inbox | Persistent record                                                              | `notifications` table                                                                |

**Push acknowledgement fallback:** for shop new-order and rider assignment, the app calls
`POST /notifications/ack` when the push is displayed. If no ack within 60 s → the push rings once more and the staff orders board gets a live alert (D-089; was SMS).

## 2. Event → notification matrix

| Event                                       | Buyer                                     | Shop                                                                         | Rider             | Admin                 |
| ------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- | ----------------- | --------------------- |
| `order.placed`                              | inbox                                     | push MAX + ring; second ring + staff alert if no ack 60 s; reminder at 2 min |                   | bell + email (D-117)  |
| `order.confirmed`                           | push                                      |                                                                              |                   |                       |
| `order.rejected` / auto-cancel              | push                                      | push (timeout warning)                                                       |                   |                       |
| `order.ready`                               | push                                      |                                                                              |                   |                       |
| `delivery.offer`                            |                                           |                                                                              | push MAX + socket |                       |
| `delivery.assigned`                         | push (rider name, vehicle no.)            | push                                                                         |                   |                       |
| `delivery.no_rider_found`                   | push ("finding a rider is taking longer") | push + options                                                               |                   | bell + email 2nd time |
| `delivery.picked_up`                        | push with delivery code (also on screen)  | push                                                                         |                   |                       |
| `delivery.arrived_drop`                     | push "Rider is outside"                   |                                                                              |                   |                       |
| `order.delivered`                           | push + rate prompt                        | push                                                                         | push earning      |                       |
| `delivery.failed`                           | push                                      | push (return coming)                                                         |                   | bell + email (D-117)  |
| `verification.approved/rejected/needs_info` |                                           | push                                                                         | push              |                       |
| `verification.submitted`                    |                                           |                                                                              |                   | panel badge           |
| `rider.cash_limit_80/100`                   |                                           |                                                                              | push              |                       |
| `cash_deposit.verified/rejected`            |                                           |                                                                              | push              |                       |
| `payout.paid`                               |                                           | push                                                                         | push              |                       |
| `ticket.updated`                            | push                                      | push                                                                         | push              |                       |
| `order.stuck` / reconciliation failure      |                                           |                                                                              |                   | bell + email (D-117)  |

Staff alerts (D-117, replaces D-109): every Admin entry above is a `staff_alerts` row shown in the panel's header
bell and Alerts page, and emailed once (no ack in 60 s → "shop has not seen the order"; still PLACED at the 2-min
reminder → "stuck", before the 5-min auto-cancel). Email goes to `app_settings['alerts.email'].recipients`, one per
order per alert kind, at most `maxPerHour` per hour, with the order number and a panel link only (no names, phones or
addresses). Phone push for staff comes later.

## 3. Template example (`packages/shared/src/i18n/notifications.ts`)

```ts
orderPlacedShop: {
  ur: { title: 'نیا آرڈر! {{orderNo}}', body: '{{count}} اشیاء — Rs {{total}}۔ 5 منٹ میں قبول کریں' },
  en: { title: 'New order! {{orderNo}}', body: '{{count}} items — Rs {{total}}. Accept within 5 minutes' },
}
```

Push texts live in `packages/shared/src/i18n/notifications.ts` (Urdu + English). Security pushes (D-089): "reset code issued" and "password changed" go to every phone of the account.

## 4. Device token hygiene

- Token sent on login and whenever FCM refreshes it (`PUT /me/device`).
- Invalid-token responses from FCM delete the token.
- Logout removes the device's token.
