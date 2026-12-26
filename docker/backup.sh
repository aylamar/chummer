#!/bin/sh
# Backup service for docker compose: dumps the database and archives the uploaded rules data into
# /backups every BACKUP_INTERVAL seconds, and deletes backups older than BACKUP_KEEP_DAYS days.
# Run once with: docker compose run --rm backup once
set -eu
# Backups hold every account and character: only root on the host may read them.
umask 077

INTERVAL="${BACKUP_INTERVAL:-86400}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
export PGPASSWORD="${POSTGRES_PASSWORD:-chummer}"

backup() {
	stamp="$(date -u +%Y%m%d-%H%M%S)"
	pg_dump -h db -U "${POSTGRES_USER:-chummer}" -d "${POSTGRES_DB:-chummer}" -Fc \
		-f "/backups/chummer-$stamp.dump.partial"
	mv "/backups/chummer-$stamp.dump.partial" "/backups/chummer-$stamp.dump"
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
	backup || echo "backup failed" >&2
	sleep "$INTERVAL"
done
