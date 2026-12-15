# Phone checks before the pilot (owner, by hand)

The automated tests cover the server (rules, money, security, timers). These checks cover what only a
real Android phone can show: pushes, ringing, GPS, camera, battery savers, Urdu on screen, slow networks.
Do them on the **new dev build** (D-071, D-096 need it — Expo Go has no pushes) against **staging**, with
3 phones: one buyer, one shop owner, one rider. Use cheap phones if you can (Tecno, Infinix, Itel, Redmi).

Tick each line. If something fails, write the step number, the phone model and what you saw in the
pilot fix list (`docs/runbooks/pilot.md` §6).

## 0. Setup (once)

- [ ] 0.1 Install the dev build on all 3 phones. Allow notifications when asked.
- [ ] 0.2 On the shop and rider phones open **Account → Make sure alerts ring** and follow it for that maker.
      Then press **Test ring** with the screen off — it must ring within 10 s (D-096).
- [ ] 0.3 Staff panel: one staff account per role you will use (Super admin, Ops, Finance), each with
      the authenticator app.

## 1. Buyer phone

- [ ] 1.1 First open: language screen → choose **اردو**. Every screen after that is Urdu and right-to-left.
- [ ] 1.2 Welcome → Buyer → phone + password → the **recovery code** is shown once. Write it down.
- [ ] 1.3 Name, then location: allow GPS; the map pin is where you stand (within ~50 m).
- [ ] 1.4 Home shows nearby shops and products with photos. Turn on **Save data** (Account): photos become
      small and the map shows only when tapped (D-107).
- [ ] 1.5 Search in Roman Urdu (e.g. "cheeni", "doodh") and in Urdu script: results appear.
- [ ] 1.6 Filters: **In stock only** and a price range change the list (D-104).
- [ ] 1.7 Add 2 products from one shop to the basket; try adding from a second shop — the app asks to
      clear the basket (one shop per basket).
- [ ] 1.8 Checkout → Cash on delivery → place the order. The order screen shows the **delivery code**.
- [ ] 1.9 Lock the phone. When the shop accepts, a push arrives in Urdu; tapping it opens the order.
- [ ] 1.10 Put the phone in airplane mode while browsing: already-seen shops still show (offline cache);
      ordering says you are offline.
- [ ] 1.11 After delivery: rate the shop and the rider; open a complaint with a photo within 24 h.
- [ ] 1.12 **Shop again** on Home puts the last delivered basket back (D-102).
- [ ] 1.13 Log out, then **Forgot password** with the recovery code → new password works, a new recovery
      code is shown, and the old one no longer works.
- [ ] 1.14 Switch to English in Account: every text changes, nothing is left in the other language.

## 2. Shop owner phone

- [ ] 2.1 Welcome → Shop owner → open your shop wizard: CNIC photos, shop photo, hours, location on map.
- [ ] 2.2 Staff panel → Verification: approve the shop. A push "shop approved" arrives.
- [ ] 2.3 Add a product with the camera in under 60 s; the category suggestion is sensible.
- [ ] 2.4 Screen off, phone in pocket: a new order **rings full-screen** until answered. Do not touch it
      for 60 s → it rings a second time and staff get an alert (Orders board).
- [ ] 2.5 Accept → Ready → **Request a rider**; the pickup code shows on the order.
- [ ] 2.6 Second order: deliver yourself → enter the buyer's code → Delivered.
- [ ] 2.7 Third order: do nothing for 5 minutes → it is cancelled and the buyer is told why (D-101).
- [ ] 2.8 Airplane mode → switch 3 products out of stock → back online: the switches are sent by
      themselves and the buyer sees them as out of stock (D-106).
- [ ] 2.9 Set tracked stock to 2 and sell 2: a "low stock" then "sold out" push arrives (D-105).
- [ ] 2.10 Holiday mode for tomorrow: the shop disappears from the buyer's lists only on those days (D-098).
- [ ] 2.11 Money tab: balance, this week's charges, last statement → **Share** opens WhatsApp (D-103).
- [ ] 2.12 Monday bill: pay with a reference number and a screenshot; staff confirm in Finance → the bill
      shows paid and the balance drops.
- [ ] 2.13 Cash job: under **Cash riders still have to bring you**, press **Rider gave me the cash**; it leaves the list.

## 3. Rider phone

- [ ] 3.1 Welcome → Rider → become a rider: CNIC, licence, bike photo. Staff approve in Verification → Riders.
- [ ] 3.2 Go online; allow location **all the time**. A notification says location is in use
      (foreground service). Lock the phone for 10 minutes — the staff map still shows the rider moving.
- [ ] 3.3 A job offer **rings** with the screen off; accept. A second rider pressing at the same time
      gets "already taken".
- [ ] 3.4 At the shop: enter the pickup code, take the proof photo → Picked up.
- [ ] 3.5 Far from the buyer (> 200 m): Delivered is refused. At the buyer: enter the delivery code,
      photo, cash collected → Delivered.
- [ ] 3.6 Buyer not answering: wait, call twice → **Return to shop** with the return code; stock comes back.
- [ ] 3.7 Decline an offer (no penalty). Accept one then drop it → a strike shows in Earnings.
- [ ] 3.8 Earnings shows today's jobs and cash to give back to shops.
- [ ] 3.9 Poor signal (2G or walk into a basement): location points are kept and sent when signal returns.

## 4. Staff panel (computer)

- [ ] 4.1 Log in with password + authenticator code; a wrong code 5 times is refused.
- [ ] 4.2 Orders board shows the live orders; a "stuck" order is highlighted; cancel one with a reason.
- [ ] 4.3 Riders & delivery: live map, assign a rider by hand, redispatch.
- [ ] 4.4 Pilot numbers (KPI) and Finance → Transactions open and show today's orders after the hourly
      rollup (or press Refresh).
- [ ] 4.5 Users: look up the buyer, issue a one-time reset code after the identity check; it works once.
- [ ] 4.6 A staff member limited to one district sees nothing from another district (lists, orders, bills).
- [ ] 4.7 Audit log shows every staff action above.

## 5. Done when

All lines ticked on at least two phone makers, no ring missed with the screen off, and no Urdu screen
with English left on it.
