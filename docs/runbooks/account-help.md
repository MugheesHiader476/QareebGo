# Runbook — account help without SMS (D-089)

QareebGo has no SMS. People sign in with their number and a password and reset it with the recovery
code they saved. This runbook is for staff when that is not enough. Every step happens in the staff
panel → **Users** (needs the `users.login_reset` permission: super admin or ops) and is audit-logged.

## 1. "I forgot my password and lost my recovery code"

1. Find the account by the number the person gives you.
2. Check that the caller is the owner — **never** only because they know the number:
   - **Shop owner or rider** (KYC on file): a live video call; compare their face and CNIC with the
     approved KYC selfie and CNIC photos (Verification → the application). Choose **KYC selfie**.
   - **Buyer**: ask about their own past orders — shop names, items, dates, the delivery area. Wrong or
     vague answers = stop. Choose **Order details**.
   - Anything else (e.g. meeting in person with the original CNIC): only a **super admin**, with a full
     note. Choose **Other**.
3. Write what you checked in the note (no CNIC numbers, no passwords), tick the confirmation and make
   the code.
4. Read the code to the person **on a voice call or in person**. Never send it to a different number
   or to someone who called "for" the owner. It works once, for 30 minutes.
5. The account's phones get a push "a reset code was issued". If the real owner calls to say they did
   not ask for it: suspend the account (§2) and investigate.

Limits: one active code per account (a new one replaces the old), 3 per account per day, 10 per staff
member per hour.

## 2. Suspend, ban, restore

- **Suspend**: temporary; every phone is logged out; login answers "account blocked".
- **Ban**: also blocks the number from signing up again (`banned_identities`). Use for fraud.
- **Restore** (Active): the person can log in again. A ban's number block stays in the list — tell the
  owner if a banned number must be released completely.
- Always write the reason; it is in the audit log.

## 3. "Someone registered my number" (number squatting)

Numbers are not ownership-verified (D-089), so a stranger can create an account with someone else's
number. When the real owner complains:

1. Ask for proof of ownership: a live call **to that number** answered by them, plus CNIC in person or
   on video; the PTA SIM-information check (send the CNIC number to 668) on their phone during the call.
2. If convinced, **suspend** the squatting account with the reason "number dispute" (do not delete it:
   its orders, ledger rows and audit history must stay).
3. Ask a super admin to decide the release. Never merge or silently delete accounts; any data change on
   the squatting account is a separate, audited decision. Record the outcome in the support ticket.
4. When a phone-verification provider exists (`docs/FUTURE_PHONE_VERIFICATION.md`), the verified owner
   wins disputes by default.

## 4. Old accounts with two account types (before D-082)

Development databases created before D-082 can hold accounts with two types (e.g. buyer + rider). The
database now refuses new ones but leaves old rows untouched. List them with:

```sql
SELECT user_id FROM user_roles GROUP BY user_id HAVING count(*) > 1;
```

Decide with the owner which type each account keeps; remove the other role by hand with a note in the
audit log. Never do this automatically. Production has none (it starts after D-082).

## 5. Releasing a new app build after D-089

Old app builds still try SMS login and get "please update". After the new build is live in the Play
Store, raise `app.minVersion` (Settings) to the new version so every old build shows the update screen.
