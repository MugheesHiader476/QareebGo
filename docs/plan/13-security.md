# 13 — Security

Baselines: OWASP ASVS L2 (API & admin), OWASP MASVS L1 (mobile), OWASP API Top 10.

## 1. Threat model (what attackers want here)

| Attacker                           | Goal                                        | Main controls                                                                                                                                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fraudulent shop                    | Take COD orders and not deliver, sell fakes | KYC + CNIC hash ban list, delivery OTP (no OTP = no money), payouts only after 24 h dispute window, ratings, admin suspension                                                                                                                                                              |
| Fraudulent rider                   | Steal goods or cash                         | KYC, tiers (value & cash limits), GPS trail, OTP/photo proofs, guarantor, CNIC ban                                                                                                                                                                                                         |
| Fake buyer / prank orders          | Waste shop & rider time                     | Phone + password sign-in (number not ownership-verified — D-089), COD limit for new buyers (e.g. ≤ PKR 10,000 first 3 orders), no-show tracking → COD disabled                                                                                                                             |
| SMS pumping                        | Burn SMS budget                             | **Gone (D-089): the app sends no SMS.** Sign-up/login limits per IP and per number, +92 mobile only, Cloudflare bot rules                                                                                                                                                                  |
| Account takeover                   | Steal shop payouts                          | Password (argon2id, server strength policy, 5 tries per number+network, 50/day) + recovery code / staff reset after identity check, "password changed" push to every phone, refresh rotation with reuse detection, payout account change requires re-verification + 48 h hold + SMS notice |
| Number squatting (D-089)           | Register someone else's number              | Residual risk while no verification provider: shop/rider KYC (CNIC + selfie), staff number-release dispute and ban (`runbooks/account-help.md`), `phone_verified_at` never set without a provider, future provider seam (`docs/FUTURE_PHONE_VERIFICATION.md`)                              |
| IDOR / data scraping               | Read other people's orders, phones          | Ownership checks everywhere, 404 for not-yours, UUIDs, rate limits, phone shown only during active orders                                                                                                                                                                                  |
| Insider (admin)                    | Leak CNICs, fake payouts                    | Least-privilege roles, district scope, audited document views, watermarking, two-person approval for payouts/refunds above threshold                                                                                                                                                       |
| Prompt injection via product names | Manipulate category suggestion              | LLM output constrained to allow-listed category ids, no tools, no secrets, shopkeeper confirms, moderation ([07](07-catalog-and-categories.md) §2.3)                                                                                                                                       |

## 2. Controls checklist

### API

- [ ] Global `ValidationPipe` with Zod; unknown fields rejected; max body 100 KB (uploads go direct to storage).
- [ ] Ownership-scoped repositories; integration tests for cross-tenant access on every resource.
- [ ] Parameterised queries only (Prisma / tagged `$queryRaw`); `$queryRawUnsafe` banned by lint rule.
- [ ] Rate limits: Cloudflare (edge) + `@nestjs/throttler` with Redis store (per user & IP), stricter on auth (login, sign-up, password reset), search, accept-offer.
- [ ] Idempotency keys on money/state-changing POSTs.
- [ ] CORS: only admin & web origins; mobile doesn't need CORS.
- [ ] Security headers via Helmet; admin & web: strict CSP, `frame-ancestors 'none'`.
- [ ] Errors never leak stack traces or SQL; request id returned instead.
- [ ] Secrets from environment / secret manager; boot fails on missing or default secrets in prod.
- [ ] Dependency scanning (`pnpm audit`, Renovate), container image scanning, CodeQL.
- [ ] JWT: short expiry, `kid` rotation, algorithm pinned, audience/issuer checked.
- [ ] Webhooks: HMAC signature + timestamp tolerance + replay protection.
- [ ] SSRF: the API never fetches user-supplied URLs (no such feature). Image processing reads only our own bucket keys.

### Data

- [ ] TLS everywhere (Cloudflare → origin with Full (strict) TLS; DB & Redis TLS).
- [ ] Encryption at rest (managed DB/storage) + app-level encryption for CNIC, payout account numbers, TOTP secrets.
- [ ] Private bucket for KYC/proofs; presigned URLs with short TTL; bucket policy denies public access.
- [ ] EXIF stripped from all served images (GPS of homes!).
- [ ] Logs: redact phone (show last 4), tokens, passwords, recovery/reset codes, CNIC, addresses (pino redact paths). Never log request bodies of auth/KYC endpoints.
- [ ] Backups encrypted; restore tested quarterly.
- [ ] Account deletion & data retention per [04](04-database.md) §6.

### Mobile

- [ ] Tokens in SecureStore only; nothing sensitive in MMKV/AsyncStorage.
- [ ] HTTPS only (`usesCleartextTraffic=false`); consider certificate pinning in R2 (with backup pins and OTA kill-switch).
- [ ] No secrets in the app bundle (only public config: API URL, Sentry DSN, Maps key restricted to package name + SHA-1).
- [ ] R8 obfuscation; disable debug in release; `FLAG_SECURE` on recovery-code / forgot-password / delivery-code / KYC screens (prevents screenshots & recents thumbnails).
- [ ] Camera-only capture for KYC; validate on server anyway.
- [ ] Play Integrity (R2) for riders/shops.
- [ ] Deep links validated (Android App Links with `assetlinks.json`).

### Admin

- [ ] Cloudflare Access + password + TOTP; session cookie httpOnly/Secure/SameSite=Strict; CSRF token on mutations.
- [ ] Role & district checks on the API (UI hiding is not security).
- [ ] Audit log for every write and every KYC view; audit log table is append-only at DB-grant level.

### Business-logic guards

- [ ] Price & totals always recomputed server-side from DB; client prices ignored.
- [ ] Quantity 1–99, max 50 lines per order, max order value configurable (default PKR 300,000).
- [ ] A rider cannot deliver their own shop's order; a buyer cannot order from their own shop (prevents fake-volume/commission games).
- [ ] Pickup/delivery codes: 5 attempts then lock; passwords: 5 per number+network / 15 min and 50 per number / day; constant-time compare; not logged.
- [ ] Payout account change → 48 h payout hold + push to every phone of the account.

## 3. Incident response (short)

1. Detect (Sentry/alerts/reports) → 2. Contain (suspend accounts, rotate keys, feature-flag off) →
2. Investigate with audit logs & request ids → 4. Notify affected users if personal data exposed →
3. Post-mortem in `docs/incidents/`. Keep an on-call phone list and a "kill switch" setting
   for ordering per district.

## 4. Compliance notes (Pakistan)

- Prevention of Electronic Crimes Act (PECA) 2016 and the pending Personal Data Protection law: collect minimum data, get consent, publish privacy policy, allow deletion.
- Google Play: Data safety form, account deletion (in-app + web URL), prominent disclosure for location, CNIC photo use declared, target API level kept current.
- Tax: platform commission invoices; check FBR/provincial sales tax on services with an accountant.
