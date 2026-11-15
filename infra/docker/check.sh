#!/bin/sh
# Verifies every local service actually works (roadmap task 0.4).
# Usage: pnpm infra:check   (after pnpm infra:up)
set -eu

cd "$(dirname "$0")"
COMPOSE="docker compose -f docker-compose.dev.yml"
DB_USER="${POSTGRES_USER:-qareebgo}"
DB_NAME="${POSTGRES_DB:-qareebgo}"
S3_PORT="${S3_PORT:-9000}"
MAIL_UI_PORT="${MAIL_UI_PORT:-8025}"
PUBLIC_BUCKET="${S3_PUBLIC_BUCKET:-qareebgo-public}"
PRIVATE_BUCKET="${S3_PRIVATE_BUCKET:-qareebgo-private}"
failures=0

pass() { printf '  \033[32mPASS\033[0m %s\n' "$1"; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; failures=$((failures + 1)); }

sql() { $COMPOSE exec -T db psql -U "$DB_USER" -d "$1" -tAc "$2"; }

echo "PostgreSQL + PostGIS"
for db in "$DB_NAME" "${DB_NAME}_test"; do
	exts=$(sql "$db" "SELECT string_agg(extname, ',' ORDER BY extname) FROM pg_extension WHERE extname IN ('postgis','pg_trgm','unaccent','citext','pgcrypto');" || true)
	if [ "$exts" = "citext,pg_trgm,pgcrypto,postgis,unaccent" ]; then pass "$db: extensions $exts"; else fail "$db: extensions found '$exts'"; fi
done
# Road distance is not needed here — straight-line distance between two Lahore points (~7 km).
km=$(sql "$DB_NAME" "SELECT round((ST_Distance('SRID=4326;POINT(74.3587 31.5204)'::geography, 'SRID=4326;POINT(74.3436 31.4504)'::geography) / 1000)::numeric, 1);" || true)
case "$km" in 7.*|8.*) pass "PostGIS distance query: ${km} km" ;; *) fail "PostGIS distance query returned '$km'" ;; esac
trgm=$(sql "$DB_NAME" "SELECT similarity('cheeni', 'cheeni 1kg') > 0.3;" || true)
if [ "$trgm" = "t" ]; then pass "pg_trgm fuzzy match (cheeni ~ cheeni 1kg)"; else fail "pg_trgm similarity"; fi

echo "Redis"
if [ "$($COMPOSE exec -T redis redis-cli ping 2>/dev/null)" = "PONG" ]; then pass "PING → PONG"; else fail "redis ping"; fi
$COMPOSE exec -T redis redis-cli set qareebgo:check ok EX 30 >/dev/null 2>&1 || true
if [ "$($COMPOSE exec -T redis redis-cli get qareebgo:check 2>/dev/null)" = "ok" ]; then pass "SET/GET"; else fail "redis set/get"; fi

echo "File storage (S3 API)"
if curl -fsS "http://127.0.0.1:${S3_PORT}/health" >/dev/null 2>&1; then pass "health endpoint"; else fail "storage health"; fi
aws_run() {
	$COMPOSE run --rm -T --no-deps --entrypoint aws storage-init --endpoint-url http://storage:9000 "$@"
}
buckets=$(aws_run s3api list-buckets --query 'Buckets[].Name' --output text 2>/dev/null || true)
for b in "$PUBLIC_BUCKET" "$PRIVATE_BUCKET"; do
	case " $buckets " in *"$b"*) pass "bucket $b exists" ;; *) fail "bucket $b missing (found: $buckets)" ;; esac
done
# Upload a small file to both buckets, then read them WITHOUT credentials.
aws_run s3api put-object --bucket "$PUBLIC_BUCKET" --key check/hello.txt --body /init/create-buckets.sh >/dev/null 2>&1 || true
aws_run s3api put-object --bucket "$PRIVATE_BUCKET" --key check/secret.txt --body /init/create-buckets.sh >/dev/null 2>&1 || true
pub=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${S3_PORT}/${PUBLIC_BUCKET}/check/hello.txt")
priv=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${S3_PORT}/${PRIVATE_BUCKET}/check/secret.txt")
if [ "$pub" = "200" ]; then pass "public bucket readable without keys (HTTP $pub)"; else fail "public bucket anonymous read gave HTTP $pub"; fi
if [ "$priv" = "403" ]; then pass "private bucket blocked without keys (HTTP $priv)"; else fail "private bucket anonymous read gave HTTP $priv (expected 403)"; fi

echo "Mail catcher"
if curl -fsS "http://127.0.0.1:${MAIL_UI_PORT}/api/v1/info" >/dev/null 2>&1; then pass "inbox UI/API on http://127.0.0.1:${MAIL_UI_PORT}"; else fail "mailpit not reachable"; fi

echo
if [ "$failures" -eq 0 ]; then echo "All local services OK."; else echo "$failures check(s) failed."; exit 1; fi
