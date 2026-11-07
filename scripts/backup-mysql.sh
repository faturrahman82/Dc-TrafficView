#!/usr/bin/env bash
# Backup MySQL DC-TrafficView untuk VPS Linux. Contoh cron harian pukul 02:00:
#   0 2 * * * DB_PASSWORD='...' /home/<user>/dc-trafficview/scripts/backup-mysql.sh >> /var/log/dctv-backup.log 2>&1
set -euo pipefail

DB_NAME="${DB_NAME:-dctrafficview}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
OUT_DIR="${OUT_DIR:-$(dirname "$0")/../backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$OUT_DIR"
file="$OUT_DIR/${DB_NAME}-$(date +%Y%m%d-%H%M%S).sql.gz"
umask 077
MYSQL_PWD="${DB_PASSWORD:-}" mysqldump --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --routines --no-tablespaces --default-character-set=utf8mb4 "$DB_NAME" | gzip > "$file"

# Pastikan berkas utuh: gzip valid dan penanda akhir dump ada.
gzip -t "$file"
zcat "$file" | tail -n 3 | grep -q "Dump completed" || { echo "Backup tidak lengkap: $file" >&2; exit 1; }

find "$OUT_DIR" -name "${DB_NAME}-*.sql.gz" -mtime +"$KEEP_DAYS" -delete
echo "Backup selesai: $file ($(du -h "$file" | cut -f1))"
