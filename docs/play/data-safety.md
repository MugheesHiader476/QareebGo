# Google Play — Data safety form answers (task 6.4)

Fill the Play Console form with these answers. Keep them in sync with `apps/web/app/privacy/page.tsx`.

**Does your app collect or share user data?** Yes. **Encrypted in transit?** Yes (HTTPS only).
**Can users request deletion?** Yes — in the app (Account → Delete my account) and at `https://<domain>/delete-account`.

| Data type (Play name)                           | Collected           | Shared | Optional?                                                         | Purposes                                                                |
| ----------------------------------------------- | ------------------- | ------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Name                                            | Yes                 | No     | Required                                                          | App functionality, Account management                                   |
| Phone number                                    | Yes                 | No     | Required                                                          | Account management (sign-in), App functionality, Fraud prevention       |
| Address (delivery addresses)                    | Yes                 | No     | Required to order                                                 | App functionality                                                       |
| Precise location                                | Yes                 | No     | Buyers: optional (address pin); **riders: required while online** | App functionality, Fraud prevention                                     |
| Approximate location                            | Yes                 | No     | Optional                                                          | App functionality (nearby shops)                                        |
| Photos                                          | Yes                 | No     | Required for shops/riders                                         | App functionality (products, proof of delivery), Fraud prevention (KYC) |
| Government ID (in "Other personal info")        | Yes (CNIC, licence) | No     | Shops & riders only                                               | Fraud prevention, security, and compliance                              |
| Purchase history (orders)                       | Yes                 | No     | Required                                                          | App functionality                                                       |
| In-app messages (complaints)                    | Yes                 | No     | Optional                                                          | App functionality, Customer support                                     |
| Other user-generated content (ratings, reviews) | Yes                 | No     | Optional                                                          | App functionality                                                       |
| Crash logs / diagnostics                        | Yes                 | No     | Required                                                          | Analytics (stability)                                                   |
| Device or other IDs (push token)                | Yes                 | No     | Required                                                          | App functionality (notifications)                                       |

"Shared" = No: shops and riders seeing the order details they need is part of the service the user asked for
(Play's definition excludes it); service providers (hosting, push) act on our behalf. QareebGo sends no SMS (D-089). The password is collected for sign-in and stored only as a one-way hash.

**Not collected:** email, financial/payment card info (payments go to the shop directly), contacts, SMS/call
logs, health, web history, audio, files, calendar.

## Permissions to declare

| Permission                                                                    | Why                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`                              | Buyers: find nearby shops and pin the delivery address. Riders: offer nearby jobs and show the buyer where the parcel is.                                                                                                                                                   |
| `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` (added by expo-location) | Riders only, while online or on a job: location keeps updating with a **visible notification**; stops when the rider goes offline. Play asks for a short video of this in the foreground-service declaration. A prominent disclosure is shown before the first time online. |
| `CAMERA` (expo-camera)                                                        | Photos of products, ID documents, and proof of pickup/delivery.                                                                                                                                                                                                             |
| `POST_NOTIFICATIONS`, `VIBRATE`                                               | New orders (shops), job offers (riders), order updates (buyers).                                                                                                                                                                                                            |

`ACCESS_BACKGROUND_LOCATION` and `RECORD_AUDIO` are **blocked** in `app.json` — the app never requests them,
so no background-location declaration is needed.
