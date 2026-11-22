# Restore the database

**Targets:** lose at most 5 minutes of data (provider point-in-time restore), back online in 2 hours.
Practise this every 3 months on a throw-away database.

## A. Provider point-in-time restore (normal case)

1. Provider console → PostgreSQL → _Restore / fork to a point in time_ → choose a time just before the problem → new database.
2. Check it: connect read-only, `SELECT count(*) FROM orders;`, latest `orders.placed_at` looks right.
3. Put the API in maintenance: `docker compose stop api-1 api-2 worker`.
4. Change `DATABASE_URL` in `api.env` to the restored database; `docker compose up -d`.
5. Run the money check: admin panel → Finance → _Run money checks now_; it must pass.

## B. From the nightly off-site copy (provider lost)

1. Download the newest `qareebgo-YYYYMMDD-HHMM.dump.age` with `rclone`.
2. Decrypt with the offline private key: `age -d -i key.txt file.dump.age > qareebgo.dump`.
3. New PostgreSQL 17 + PostGIS: `CREATE EXTENSION postgis; pg_restore --no-owner -d $NEW_URL qareebgo.dump`.
4. Continue from A.4. Data after the dump time is lost — tell shops to re-check that day's orders.

Ledger rows are append-only (database triggers); a restore never needs manual edits — the nightly
check posts anything missing and reports drift.
