#!/bin/sh
# Runs once when the database volume is first created (docker-entrypoint-initdb.d).
# Enables the extensions QareebGo needs (docs/plan/04-database.md) in the main database
# and creates a separate test database with the same extensions.
set -eu

EXTENSIONS="postgis pg_trgm unaccent citext pgcrypto"

enable_extensions() {
	for ext in $EXTENSIONS; do
		psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -c "CREATE EXTENSION IF NOT EXISTS \"$ext\";"
	done
}

enable_extensions "$POSTGRES_DB"

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
	-c "CREATE DATABASE ${POSTGRES_DB}_test OWNER \"$POSTGRES_USER\";"
enable_extensions "${POSTGRES_DB}_test"

# Scratch database Prisma uses to verify migrations (prisma migrate dev).
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
	-c "CREATE DATABASE ${POSTGRES_DB}_shadow OWNER \"$POSTGRES_USER\";"
