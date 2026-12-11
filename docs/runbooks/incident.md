# Incident response (short — docs/plan/13 §3)

1. **Contain:** API down → check `https://api.<domain>/health/ready`, `docker compose ps`, `docker compose logs --tail=200 api-lb api-1 api-2 worker`.
   Abuse/attack → Cloudflare: _Under Attack_ mode or a rate-limit / block rule.
2. **Suspected data leak or stolen secret:** rotate it at once (`rotate-secrets.md`), revoke all staff sessions
   (restart with a new `SESSION_SECRET`), and log in to the audit log to see what was viewed.
3. **Money looks wrong:** admin → Finance → _Run money checks now_. Never edit ledger rows; corrections
   are new entries (credits/charges with a reason).
4. **Write it down:** what happened, when, who was affected, what was changed — within 24 h.
5. **Tell people** if personal data leaked: affected users and, where required, the authorities (PECA 2016).
