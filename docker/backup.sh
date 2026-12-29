#!/bin/sh
# Backup service for docker compose: dumps the database and archives the uploaded rules data into
# /backups every BACKUP_INTERVAL seconds, and deletes backups older than BACKUP_KEEP_DAYS days.
# Run once with: docker compose run --rm backup once
# With DATABASE_URL (docker-compose.external-db.yml) it dumps that server instead of the bundled one.
# BACKUP_DATABASE=false archives only the rules data.
set -eu
# Backups hold every account and character: only root on the host may read them.
umask 077

INTERVAL="${BACKUP_INTERVAL:-86400}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
export PGPASSWORD="${POSTGRES_PASSWORD:-chummer}"

dump() {
	if [ -n "${DATABASE_URL:-}" ]; then
		pg_dump -d "$DATABASE_URL" "$@"
	else
		pg_dump -h db -U "${POSTGRES_USER:-chummer}" -d "${POSTGRES_DB:-chummer}" "$@"
	fi
}

backup() {
	stamp="$(date -u +%Y%m%d-%H%M%S)"
	if [ "${BACKUP_DATABASE:-true}" != "false" ]; then
		dump -Fc -f "/backups/chummer-$stamp.dump.partial" || {
			rm -f "/backups/chummer-$stamp.dump.partial"
			return 1
		}
		mv "/backups/chummer-$stamp.dump.partial" "/backups/chummer-$stamp.dump"
	fi
	tar -czf "/backups/datapacks-$stamp.tar.gz" -C /data .
	find /backups -maxdepth 1 \( -name 'chummer-*.dump' -o -name 'datapacks-*.tar.gz' \) \
		-mtime "+$KEEP_DAYS" -delete
	echo "backup $stamp done"
}

if [ "${1:-}" = "once" ]; then
	backup
	exit 0
fi
while true; do
	# A new shell, because set -e does nothing in a function called before ||: a failed dump would go
	# on to delete old backups.
	sh "$0" once || echo "backup failed" >&2
	sleep "$INTERVAL"
done
