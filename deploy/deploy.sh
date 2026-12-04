#!/usr/bin/env bash
# Update the running site to the newest code on main and (re)start it.
# Safe to run any number of times; the GitHub deploy workflow runs it over SSH after CI passes.
#
#   bash deploy/deploy.sh               pull, rebuild what changed, restart, seed the demo
#   SKIP_PULL=1 bash deploy/deploy.sh   same without the git pull (used by bootstrap.sh)
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh
require_env_file

if [ "${SKIP_PULL:-0}" != "1" ]; then
  # Fast-forward only: if the server's copy was edited by hand this stops instead of merging.
  git -C .. pull --ff-only --quiet
fi
echo "Deploying $(git -C .. rev-parse --short HEAD 2>/dev/null || echo unknown)"

# A managed database must be reachable before anything starts, with a clear message if not.
if ! uses_local_db; then
  if ! db_ping; then
    die "Cannot reach the database in DATABASE_URL. Check the password, and that the database server's firewall allows this server's public IP address (docs/DEPLOY.md)."
  fi
fi

# Small servers run out of memory building two images at once.
export COMPOSE_PARALLEL_LIMIT=1
# Builds changed images, starts everything, and waits until every health check passes.
docker compose up -d --build --wait --wait-timeout 300

# The read-only demo needs its invented sample data. The command is idempotent.
demo=$(env_value DEMO_ENABLED)
if [ "${demo:-true}" = "true" ]; then
  docker compose exec -T api python -m app.cli seed-demo
fi

# Old image layers pile up on a small disk.
docker image prune -f >/dev/null

echo "Done. Dashboard: https://$(env_value WEB_HOST)   API: https://$(env_value API_HOST)"
