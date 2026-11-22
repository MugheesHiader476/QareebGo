#!/bin/sh
# Every night at 03:00 Pakistan time: dump → encrypt → upload → keep 30 days.
# Needs: DATABASE_URL, AGE_RECIPIENT (public key), RCLONE_REMOTE (e.g. "b2:qareebgo-backups"),
# and rclone settings as RCLONE_CONFIG_<NAME>_* environment variables (see backup.env.example).
# Run once now (test a restore!):  docker compose run --rm backup once
set -eu
: "${DATABASE_URL:?}" "${AGE_RECIPIENT:?}" "${RCLONE_REMOTE:?}"
export TZ=Asia/Karachi

run_backup() {
	name="qareebgo-$(date +%Y%m%d-%H%M).dump.age"
	pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" | age -r "$AGE_RECIPIENT" > "/tmp/$name"
	rclone copyto "/tmp/$name" "$RCLONE_REMOTE/$name"
	rm -f "/tmp/$name"
	rclone delete --min-age 30d "$RCLONE_REMOTE"
	echo "backup ok: $name"
}

if [ "${1:-}" = "once" ]; then run_backup; exit 0; fi
while true; do
	now=$(date +%s)
	next=$(date -d "$(date +%Y-%m-%d) 03:00" +%s 2>/dev/null || echo $((now + 86400)))
	[ "$next" -le "$now" ] && next=$((next + 86400))
	sleep $((next - now))
	run_backup || echo "backup FAILED" >&2
done
