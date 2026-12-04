# shellcheck shell=bash
# Shared helpers for deploy.sh, backup.sh and restore.sh. Source it from inside deploy/; never run it.

die() { echo "$*" >&2; exit 1; }

# Value of a setting in deploy/.env (empty when missing).
env_value() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '"' || true; }

require_env_file() {
  [ -f .env ] || die "deploy/.env is missing. Run deploy/bootstrap.sh first (or copy .env.example to .env)."
  [ -n "$(env_value COMPOSE_FILE)" ] || die "deploy/.env has no COMPOSE_FILE line, so docker compose cannot find the compose files. See .env.example."
}

# True when the database runs as a container on this server.
uses_local_db() { grep -qE '^COMPOSE_FILE=.*docker-compose\.local-db\.yml' .env; }

# Prints host, port, user, password and database name of DATABASE_URL, one per line.
parse_database_url() {
  python3 - "$(env_value DATABASE_URL)" <<'PY'
import sys
from urllib.parse import unquote, urlsplit

u = urlsplit(sys.argv[1])
print(u.hostname or "")
print(u.port or 3306)
print(unquote(u.username or ""))
print(unquote(u.password or ""))
print(u.path.lstrip("/"))
PY
}

# Runs a MySQL client program (mysql, mysqldump) against the managed database from a throwaway
# container, so nothing needs installing on the server. Extra arguments go before the database
# name. The password travels in the environment, not on the command line.
external_client() {
  local program=$1
  shift
  local parts
  mapfile -t parts < <(parse_database_url)
  MYSQL_PWD="${parts[3]}" docker run --rm -i -e MYSQL_PWD mysql:8.4 "$program" \
    -h "${parts[0]}" -P "${parts[1]}" -u "${parts[2]}" --ssl-mode=REQUIRED "$@" "${parts[4]}"
}

# Is the database reachable with the configured login?
db_ping() {
  if uses_local_db; then
    docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqladmin ping -h 127.0.0.1 -uroot' >/dev/null
  else
    external_client mysql -e 'SELECT 1' >/dev/null
  fi
}

# Writes a full dump of the database to standard output.
db_dump() {
  if uses_local_db; then
    docker compose exec -T db sh -c \
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --routines --no-tablespaces "$MYSQL_DATABASE"'
  else
    external_client mysqldump --single-transaction --routines --no-tablespaces --set-gtid-purged=OFF
  fi
}

# Loads a dump from standard input.
db_load() {
  if uses_local_db; then
    docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$MYSQL_DATABASE"'
  else
    external_client mysql
  fi
}
