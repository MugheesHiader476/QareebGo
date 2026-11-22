# @qareebgo/web — public pages

QareebGo is an Android app only (D-023). This site has just the pages Google Play and users need
(task 6.4, D-079), each in English and Urdu:

| Path              | Page                                                   |
| ----------------- | ------------------------------------------------------ |
| `/`               | Get the app (Google Play link)                         |
| `/privacy`        | Privacy policy (matches `docs/play/data-safety.md`)    |
| `/terms`          | Terms of use                                           |
| `/delete-account` | How to delete an account (Play "account deletion" URL) |
| `/support`        | Contact                                                |

Business name, city, support phone/email and the Play link are **placeholders** in `lib/site.ts` — fill
them in before publishing. Static pages, strict Content-Security-Policy (`next.config.ts`), standalone
output for `infra/docker/next.Dockerfile` (`--build-arg APP=web --build-arg PORT=3000`).

```sh
pnpm dev:web            # http://127.0.0.1:3000
```
