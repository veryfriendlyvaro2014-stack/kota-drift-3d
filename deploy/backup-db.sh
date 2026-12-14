#!/bin/bash
# Backup harian database Postgres (container kota-db) -> /opt/web/backups, simpan 14 hari.
# Dipasang di VPS oleh root: cron "30 3 * * * /opt/web/backup-db.sh >> /opt/web/backups/backup.log 2>&1"
set -euo pipefail
DIR=/opt/web/backups
KEEP_DAYS=14
OUT="$DIR/kota-$(date +%F-%H%M).sql.gz"
umask 077
install -d -m 700 "$DIR"
docker exec kota-db pg_dump -U kota -d kota --no-owner | gzip -9 > "$OUT.tmp"
# berkas harus valid gzip dan berisi dump (bukan kosong) sebelum dianggap berhasil
gzip -t "$OUT.tmp"
[ "$(gzip -dc "$OUT.tmp" | wc -c)" -gt 200 ]
mv "$OUT.tmp" "$OUT"
find "$DIR" -name 'kota-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $OUT ($(du -h "$OUT" | cut -f1))"
