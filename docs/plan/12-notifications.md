# 12 — Notifications

`notifications` module consumes domain events (from the outbox) and fans out to
channels by a rules table. Templates are bilingual (`ur`, `en`) and chosen by the
recipient's `preferred_lang`. Every send is a BullMQ job with retries; failures are logged.

## 1. Channels

| Channel      | Use                                                  | Notes                                                                                |
| ------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Push (FCM)   | Everything time-sensitive                            | data + notification payload; Android channel per type ([10](10-mobile-app-ux.md) §5) |
| Socket       | Live screen updates                                  | hint only; clients refetch                                                           |
| SMS          | OTP; critical fallbacks when push isn't acknowledged | costs money → only where listed                                                      |
| In-app inbox | Persistent record                                    | `notifications` table                                                                |

**Push acknowledgement fallback:** for shop new-order and rider assignment, the app calls
`POST /notifications/ack` when the push is displayed. If no ack within 60 s → SMS.

## 2. Event → notification matrix

| Event                                       | Buyer                                     | Shop                                                   | Rider             | Admin                 |
| ------------------------------------------- | ----------------------------------------- | ------------------------------------------------------ | ----------------- | --------------------- |
| `order.placed`                              | inbox                                     | push MAX + ring; SMS if no ack 60 s; reminder at 2 min |                   |                       |
| `order.confirmed`                           | push                                      |                                                        |                   |                       |
| `order.rejected` / auto-cancel              | push + SMS                                | push (timeout warning)                                 |                   |                       |
| `order.ready`                               | push                                      |                                                        |                   |                       |
| `delivery.offer`                            |                                           |                                                        | push MAX + socket |                       |
| `delivery.assigned`                         | push (rider name, vehicle no.)            | push                                                   |                   |                       |
| `delivery.no_rider_found`                   | push ("finding a rider is taking longer") | push + options                                         |                   | ops alert if 2nd time |
| `delivery.picked_up`                        | push + **SMS with delivery code**         | push                                                   |                   |                       |
| `delivery.arrived_drop`                     | push "Rider is outside"                   |                                                        |                   |                       |
| `order.delivered`                           | push + rate prompt                        | push                                                   | push earning      |                       |
| `delivery.failed`                           | push                                      | push (return coming)                                   |                   | ops alert             |
| `verification.approved/rejected/needs_info` |                                           | push + SMS                                             | push + SMS        |                       |
| `verification.submitted`                    |                                           |                                                        |                   | panel badge           |
| `rider.cash_limit_80/100`                   |                                           |                                                        | push              |                       |
| `cash_deposit.verified/rejected`            |                                           |                                                        | push              |                       |
| `payout.paid`                               |                                           | push + SMS                                             | push + SMS        |                       |
| `ticket.updated`                            | push                                      | push                                                   | push              |                       |
| `order.stuck` / reconciliation failure      |                                           |                                                        |                   | email + panel alert   |

## 3. Template example (`packages/shared/src/i18n/notifications.ts`)

```ts
orderPlacedShop: {
  ur: { title: 'نیا آرڈر! {{orderNo}}', body: '{{count}} اشیاء — Rs {{total}}۔ 5 منٹ میں قبول کریں' },
  en: { title: 'New order! {{orderNo}}', body: '{{count}} items — Rs {{total}}. Accept within 5 minutes' },
}
```

SMS templates stay under 70 Unicode characters where possible (1 segment) or are sent in English/Roman Urdu (160 chars) to save cost — decided per template.

## 4. Device token hygiene

- Token sent on login and whenever FCM refreshes it (`PUT /me/device`).
- Invalid-token responses from FCM delete the token.
- Logout removes the device's token.
