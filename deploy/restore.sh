#!/usr/bin/env bash
# Load a dump made by backup.sh. This REPLACES the data in the database.
#
#   bash deploy/restore.sh ~/backups/trading-20261201T023000Z.sql.gz
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh
require_env_file

file="${1:-}"
if [ -z "$file" ] || [ ! -f "$file" ]; then
  die "Usage: bash deploy/restore.sh <backup-file.sql.gz>"
fi
gzip -t "$file"

echo "This will overwrite the live database with: $file"
read -r -p "Type 'yes' to continue: " answer
if [ "$answer" != "yes" ]; then
  echo "Cancelled."
  exit 1
fi

# Stop the API so nothing writes while the tables are replaced.
docker compose stop api
gunzip -c "$file" | db_load
docker compose up -d --wait
echo "Restored from $file"
