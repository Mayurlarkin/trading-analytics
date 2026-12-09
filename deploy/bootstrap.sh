#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu server (22.04 or 24.04, Arm or Intel), run as your normal
# user (not root) from inside the cloned repository:
#
#   git clone https://github.com/<your-github-user>/trading-analytics.git
#   cd trading-analytics && bash deploy/bootstrap.sh
#
# It installs Docker, writes deploy/.env (asking a few questions and generating the secrets),
# schedules the nightly backup, and starts the site. Running it again is safe: it skips whatever
# is already done.
set -euo pipefail
cd "$(dirname "$0")"
here=$(pwd)
# shellcheck source=lib.sh
. ./lib.sh

if [ "$(id -u)" -eq 0 ]; then
  die "Run this as your normal user (it uses sudo where needed), not as root."
fi

step() { printf '\n== %s\n' "$1"; }

step "Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
if ! id -nG "$USER" | grep -qw docker; then
  sudo usermod -aG docker "$USER"
fi

step "Swap (only on servers with under 4 GB of memory)"
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 4000 ] && ! swapon --show | grep -q .; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  echo "Added 2 GB of swap."
else
  echo "Nothing to do (enough memory, or swap is already on)."
fi

step "Firewall on the server (ports 80 and 443)"
# Oracle's Ubuntu images ship iptables rules that reject everything but SSH; Azure's do not.
# Only touch the rules when something would actually block the web ports. Opening the ports
# in the cloud provider's own console is a separate step (see docs/DEPLOY.md).
if sudo iptables -S INPUT | grep -qE '^-P INPUT (DROP|REJECT)|-j (REJECT|DROP)'; then
  for port in 80 443; do
    if ! sudo iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
      sudo iptables -I INPUT 1 -p tcp --dport "$port" -j ACCEPT
    fi
  done
  if ! dpkg -s iptables-persistent >/dev/null 2>&1; then
    echo iptables-persistent iptables-persistent/autosave_v4 boolean true | sudo debconf-set-selections
    echo iptables-persistent iptables-persistent/autosave_v6 boolean true | sudo debconf-set-selections
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq iptables-persistent >/dev/null
  fi
  sudo netfilter-persistent save >/dev/null
else
  echo "No blocking rules found, nothing to change."
fi

step "Settings (deploy/.env)"
if [ -f .env ]; then
  echo "deploy/.env already exists, keeping it."
else
  read -r -p "Dashboard address, e.g. mytrading.duckdns.org (no https://): " web_host
  read -r -p "API address, e.g. mytrading-api.duckdns.org: " api_host
  read -r -p "Email for certificate expiry warnings: " acme_email
  if [ -z "$web_host" ] || [ -z "$api_host" ] || [ -z "$acme_email" ]; then
    die "All three are required."
  fi

  default_choice=2
  [ "$mem_mb" -ge 3500 ] && default_choice=1
  echo
  echo "Where does the database run?"
  echo "  1) In a container on this server (needs about 4 GB of memory; this server has ${mem_mb} MB)"
  echo "  2) On a managed MySQL server such as Azure Database for MySQL"
  read -r -p "Choose 1 or 2 [$default_choice]: " db_choice
  db_choice=${db_choice:-$default_choice}

  case "$db_choice" in 1|2) ;; *) die "Please answer 1 or 2." ;; esac

  umask 077
  secret() { openssl rand -base64 "$1" | tr -d '/+=\n'; }
  # Built in a scratch file so a failed or cancelled run never leaves a half-written .env.
  rm -f .env.new
  {
    echo "WEB_HOST=$web_host"
    echo "API_HOST=$api_host"
    echo "ACME_EMAIL=$acme_email"
    echo "JWT_SECRET=$(secret 48)"
    echo "DEMO_ENABLED=true"
    if [ "$db_choice" = "1" ]; then
      db_password=$(secret 36)
      echo "COMPOSE_FILE=docker-compose.prod.yml:docker-compose.local-db.yml"
      echo "MYSQL_PASSWORD=$db_password"
      echo "MYSQL_ROOT_PASSWORD=$(secret 36)"
      echo "DATABASE_URL=mysql+pymysql://trading:$db_password@db:3306/trading"
    else
      read -r -p "Database server name, e.g. mytrading-db.mysql.database.azure.com: " ext_host >&2
      read -r -p "Database login name: " ext_user >&2
      read -r -s -p "Database password (not shown): " ext_password >&2
      echo >&2
      read -r -p "Database name [trading]: " ext_name >&2
      ext_name=${ext_name:-trading}
      if [ -z "$ext_host" ] || [ -z "$ext_user" ] || [ -z "$ext_password" ]; then
        die "Server name, login and password are all required."
      fi
      encoded=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$ext_password")
      echo "COMPOSE_FILE=docker-compose.prod.yml"
      echo "DATABASE_URL=mysql+pymysql://$ext_user:$encoded@$ext_host:3306/$ext_name?ssl_ca=/etc/ssl/certs/ca-certificates.crt"
    fi
  } > .env.new
  mv .env.new .env
  chmod 600 .env
  echo "Written. Keep a private copy of deploy/.env (a password manager is fine): it holds the"
  echo "database password and the secret that signs logins."
fi

step "DNS check"
web_host=$(env_value WEB_HOST)
api_host=$(env_value API_HOST)
my_ip=$(curl -fsS4 https://api.ipify.org || true)
ok=1
for host in "$web_host" "$api_host"; do
  resolved=$(getent ahostsv4 "$host" | awk 'NR==1 {print $1}' || true)
  echo "$host -> ${resolved:-nothing} (this server: ${my_ip:-unknown})"
  if [ -z "$resolved" ] || [ "$resolved" != "$my_ip" ]; then ok=0; fi
done
if [ "$ok" -ne 1 ]; then
  echo
  echo "At least one address does not point at this server yet. Certificates cannot be issued"
  echo "until it does, and repeated failures get rate-limited by Let's Encrypt."
  read -r -p "Continue anyway? [y/N] " go
  [ "$go" = "y" ] || { echo "Fix the DNS records, then run this script again."; exit 1; }
fi

step "Nightly backup (02:30 server time)"
job="30 2 * * * bash $here/backup.sh >> \$HOME/backups/backup.log 2>&1"
mkdir -p "$HOME/backups"
( crontab -l 2>/dev/null | grep -vF "$here/backup.sh" || true; echo "$job" ) | crontab -

step "Starting the site (the first build takes several minutes on a small server)"
# The new docker group membership only applies to new logins, so run through sg for this session.
sg docker -c "SKIP_PULL=1 bash '$here/deploy.sh'"

echo
echo "Finished. Log out and back in once so 'docker' works without sudo."
