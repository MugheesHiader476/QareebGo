# QareebGo staff admin panel (`@qareebgo/admin`)

Staff-only Next.js 16 app (Tailwind v4 + Preline, QareebGo design tokens). Customers never see it.

```bash
cp .env.example .env.local      # API_BASE_URL + a random SESSION_SECRET (openssl rand -base64 32)
pnpm --filter @qareebgo/admin dev   # http://127.0.0.1:3100 (the API must be running)
```

- **Login:** email + password, then a 6-digit code from Google/Microsoft Authenticator. The first login shows a
  QR code to set the authenticator up. The seeded super admin is set in `apps/api/.env` (`SEED_SUPER_ADMIN_*`).
- **Session:** one encrypted httpOnly cookie; `proxy.ts` renews tokens and sends ended sessions to `/login`.
- **Pages:** dashboard (live system status), audit log; other sections show which milestone builds them.
- The API enforces every permission; the sidebar only hides what a role cannot use.
