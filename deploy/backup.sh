#!/usr/bin/env bash
# Dump the database to a compressed file and delete dumps older than 14 days.
# bootstrap.sh schedules this nightly. Run it by hand any time:  bash deploy/backup.sh
# (A managed database also keeps its own automatic backups; this is an extra copy you hold.)
#
#   BACKUP_DIR        where dumps go            (default: ~/backups)
#   BACKUP_KEEP_DAYS  how long to keep them     (default: 14)
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh
require_env_file

dest="${BACKUP_DIR:-$HOME/backups}"
keep="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$dest"
chmod 700 "$dest"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$dest/trading-$stamp.sql.gz"
# Whatever goes wrong below, never leave a half-written dump lying around.
trap 'rm -f "$file.partial"' EXIT

# A consistent snapshot without locking the tables, so the site and the EA keep working.
db_dump | gzip > "$file.partial"

# A failed dump must never replace a good backup, or look like one.
gzip -t "$file.partial"
if [ "$(stat -c %s "$file.partial")" -lt 500 ]; then
  die "Backup looks empty, keeping nothing."
fi
chmod 600 "$file.partial"
mv "$file.partial" "$file"

find "$dest" -name 'trading-*.sql.gz' -mtime "+$keep" -delete
echo "Backup written: $file ($(du -h "$file" | cut -f1))"
