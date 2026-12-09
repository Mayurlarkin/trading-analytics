# Deploying for free

This puts the dashboard and API on one small always-on server with real HTTPS, so the MT5 EA can
send trades from anywhere and anyone can open the demo. The server and the free tiers below cost
nothing, but a card is needed to sign up, and the Azure route is free for **12 months only**.

```
Internet ──443──> Caddy (HTTPS, certificates)  ──> web  (static dashboard)   https://WEB_HOST
                                               └─> api  (FastAPI)            https://API_HOST
                                                     └─> MySQL: a managed server (Azure) or a
                                                         container on the same server (Oracle)
```

The files are in `deploy/`: `docker-compose.prod.yml`, `docker-compose.local-db.yml`, `Caddyfile`,
`.env.example` and the scripts `bootstrap.sh`, `deploy.sh`, `backup.sh`, `restore.sh`. Nothing
is specific to one provider: any Ubuntu server with a public address works.

## Pick a server

| | **Azure free account** | **Oracle Always Free** |
|---|---|---|
| How long free | 12 months, then billed at normal rates | no end date |
| Server | VM with about 1 GiB of memory (B2pts v2 Arm, B2ats v2 or B1s) | Arm VM, 2 cores / 12 GB |
| Database | Azure's free managed MySQL (B1MS, 32 GB) | a MySQL container on the same VM |
| Card | yes (a $1 hold; see the billing note below) | yes (verification hold; signup is often rejected) |
| Catch | the 1 GiB VM is too small for MySQL as well; free sizes are hard to find in some regions | Arm capacity is often "out of host capacity" |

**Azure is Part A, Oracle is Part B.** Both then continue with Part C.

---

# Part A: Azure

## A1. Sign up and protect yourself from surprise bills

1. Sign up at <https://azure.microsoft.com/free>. You need a phone number and a normal credit or debit card (not prepaid); Azure places a temporary hold of about $1 on it.
2. You get a **$200 credit for 30 days**. When the 30 days end or the credit is used up, **your services are disabled until you upgrade to pay-as-you-go**. Upgrading keeps the free services running and you pay only for what goes beyond the free amounts. So you will upgrade, and from then on a card is billable if you exceed a free amount.
3. Do this straight away: **Cost Management, Budgets, Add**: a monthly budget of 5 USD with email alerts at 50%, 90% and 100%. A budget only warns you; it does not stop anything, so look at **Cost analysis** after the first day and again after a week. Anything above zero means something is not free; fix it before it grows.
4. Put a reminder in your calendar for month 11. After 12 months the VM and the database are billed (roughly the price of a small server each), so decide then whether to delete everything (see "Ending the free year").

## A2. Create the database first

Create the database before the VM so you know early whether your region offers it for free accounts.

**Azure Database for MySQL flexible servers, Create:**

| Setting | Value |
|---|---|
| Resource group | create `trading-rg` (everything goes here, so it can be deleted in one go) |
| Region | **South Africa North** if offered, else the closest region that works (the VM must be in the same one) |
| MySQL version | **8.4** if offered (that is what the tests run on); 8.0 is untested |
| Workload type | Development or hobby, compute **Burstable, Standard_B1ms** |
| Storage | 32 GiB, and **switch storage auto-grow off** so it can never exceed the free 32 GB |
| High availability | off |
| Authentication | MySQL authentication; admin login `tradingadmin`; a password of 16+ letters and digits |
| Networking | **Public access**; leave "Allow public access from any Azure service" **unticked**; add the firewall rule in A4 |

If creation fails with a "region not supported" message, free accounts cannot ask Microsoft to lift a regional limit: pick another region and start again.

When it is ready: open the server, **Settings, Databases, Add**, name it `trading`, and set **Character set `utf8mb4`** with collation **`utf8mb4_0900_ai_ci`** (the form may default to `utf8mb3`, which cannot store emoji or some symbols, for example in an account label).

## A3. Create the VM

**Virtual machines, Create:**

| Setting | Value |
|---|---|
| Resource group and region | `trading-rg`, the same region as the database |
| Image | Ubuntu Server 24.04 LTS (**Arm64** for B2pts v2, x64 for B2ats v2 or B1s) |
| Size | one of **B2pts v2**, **B2ats v2** or **B1s**: these are the sizes Azure lists as free for 12 months. Use *See all sizes* and look for the free-services label. If none shows up in this region, try another region (and the database must move with it) |
| Authentication | SSH public key, username `azureuser`, *Generate new key pair*, download the `.pem` file and keep it safe |
| Inbound ports | tick **SSH, HTTP and HTTPS** |
| OS disk | Premium SSD, **64 GiB** (the free allowance is two 64 GiB disks) |
| Public IP | the default (static) is right |

Memory is only about 1 GiB, which is why the database lives elsewhere. `bootstrap.sh` adds 2 GB of swap and builds one image at a time, so the first deploy is slow (10 minutes or more) but should finish.

When it is running, copy its **public IP address**.

## A4. Let the VM reach the database

MySQL server, **Settings, Networking, Firewall rules, Add**: name `vm`, start and end IP both the VM's public IP. Save. (Only that one address can connect.)

## A5. Sign in to the VM

From PowerShell on your PC, in the folder with the downloaded key (use your own file name if you named the key pair differently; the `icacls` line stops Windows complaining that the key file is too open). Keep the key outside the repository folder, and never commit it:

```
icacls .\trading-v_key.pem /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i .\trading-v_key.pem azureuser@VM_PUBLIC_IP
```

Continue with **Part C**. When `bootstrap.sh` asks where the database runs, answer **2** and give it the server name (`...mysql.database.azure.com`), the login `tradingadmin`, the password and the database name `trading`.

## Ending the free year

To stop all charges delete the resource group: **Resource groups, trading-rg, Delete**. Download a backup first (see Backups). Azure also removes compute resources from free accounts that have been inactive for 90 days, so sign in to the portal now and then.

---

# Part B: Oracle (alternative)

1. Sign up at <https://www.oracle.com/cloud/free/>, home region **South Africa Central (Johannesburg)** (it cannot be changed). Use a normal credit or debit card; Oracle does not accept prepaid, virtual or single-use cards. A failed signup is usually a VPN or privacy extension, a name or address that differs from the card's, or a refused card type. Never click "Upgrade to Pay As You Go".
2. **Compute, Instances, Create**: image Ubuntu 24.04, shape **VM.Standard.A1.Flex** with 2 OCPUs and 12 GB, a public IPv4 address, generate and download an SSH key pair. "Out of host capacity" means Arm servers are booked: try again later or choose another availability domain. The AMD micro shape (1 GB) is too small.
3. **Networking, your VCN, subnet, Security List, Add ingress rules**: source `0.0.0.0/0`, TCP, destination ports `80` and `443` (two rules).
4. Sign in: `ssh -i C:\path\to\key ubuntu@SERVER_IP`. Continue with Part C and answer **1** (database on this server) when asked.

---

# Part C: The same for every server

## C1. Two free names with DuckDNS

1. Sign in at <https://www.duckdns.org> (GitHub login works).
2. Create two subdomains, for example `mytrading` and `mytrading-api`, and set the **current ip** of both to the server's public IP. You need two because the dashboard and the API are separate addresses.
3. Your addresses are now `mytrading.duckdns.org` (dashboard) and `mytrading-api.duckdns.org` (API). The IP does not change while the server exists, so nothing needs to keep updating DuckDNS.

## C2. Install everything

On the server:

```
git clone https://github.com/<your-github-user>/trading-analytics.git
cd trading-analytics
bash deploy/bootstrap.sh
```

Answer each question with one line, and do not press Ctrl+Z (it suspends the script; if that happens run `kill %1` and start again, nothing was changed). Right-click pastes in the PowerShell window, and a pasted password shows nothing on screen. It asks for the two addresses, an email, and where the database runs; installs Docker; writes `deploy/.env` with generated secrets; schedules the nightly backup; checks the database is reachable (managed database only); builds and starts everything. When it finishes, open your dashboard address. The login page should offer **Try the demo**.

Copy `deploy/.env` somewhere private (a password manager). It holds the database password and the secret that signs logins.

**Log out and back in once** (`exit`, then `ssh` again). Until you do, `docker` says "permission denied", because the bootstrap just added you to the `docker` group.

## C3. Create your login and API key

```
cd ~/trading-analytics/deploy
docker compose exec api python -m app.cli create-account --email you@example.com --label "IFX Live" --broker IFX --currency ZAR --server-time ny_close
docker compose exec api python -m app.cli set-password --email you@example.com
```

Each command must be on one line (a pasted line break turns the rest into a separate command). The first command prints the account's API key **once**; copy it straight into the EA's inputs and do not paste it into chat, tickets or the repository. If a key is ever exposed, revoke it with `python -m app.cli revoke-api-key ta_XXXXXXXX` (the first 11 characters) and create a new one. The second command asks for a password (10 or more characters); make it one you use nowhere else. Then sign in on the dashboard, and use **Import** to back-fill history from an MT5 report.

## C4. Point the EA at the server

1. MT5, **Tools, Options, Expert Advisors**: tick **Allow WebRequest for listed URL** and add `https://mytrading-api.duckdns.org` (your API address). Remove the old `http://127.0.0.1:8000` entry if you no longer use it.
2. On the EA's inputs set `InpApiUrl` to the same address (no path, no trailing slash) and `InpApiKey` to the key from C3.
3. Check the Experts tab: a successful sync logs the trades sent. If nothing is delivered the EA keeps its place and resends later, so a short outage loses nothing.

## C5. Automatic deploys (optional)

After this, every push to `main` that passes CI updates the live site by itself.

1. **On your PC** create a key used only for deploying: `ssh-keygen -t ed25519 -f deploy_key -N '""'` (PowerShell). This makes `deploy_key` (private) and `deploy_key.pub`.
2. **On the server** append the contents of `deploy_key.pub` as one line to `~/.ssh/authorized_keys`.
3. **On your PC** get the server's identity: `ssh-keyscan -t ed25519 SERVER_IP` and keep the line it prints.
4. In GitHub, **Settings, Secrets and variables, Actions**. Add these *secrets*: `DEPLOY_HOST` (the server IP), `DEPLOY_USER` (`azureuser` on Azure, `ubuntu` on Oracle), `DEPLOY_SSH_KEY` (the whole private `deploy_key` file), `DEPLOY_KNOWN_HOSTS` (the line from step 3). Add these *variables*: `WEB_HOST`, `API_HOST` (your two addresses), and `DEPLOY_ENABLED` = `true`.
5. Delete `deploy_key` and `deploy_key.pub` from your PC once saved.
6. Run it once by hand: **Actions, Deploy, Run workflow**. After that it runs on its own.

The workflow only runs for the `main` branch, never for pull requests, and the repository's secrets are not available to forks.

## Backups and restore

`bootstrap.sh` schedules `deploy/backup.sh` at 02:30 server time. It writes compressed dumps to `~/backups` and keeps 14 days. (Azure's managed database also keeps its own automatic backups, 7 days by default; this is a second copy that you hold.)

- Run one now: `bash ~/trading-analytics/deploy/backup.sh`
- Restore (replaces the live data): `bash ~/trading-analytics/deploy/restore.sh ~/backups/trading-<date>.sql.gz`
- **Backups on the same server do not survive losing the server.** Copy one to your PC now and then: `scp -i .\trading-v_key.pem azureuser@SERVER_IP:backups/trading-*.sql.gz .` (store it somewhere private; it contains your trades).

Practise a restore once, on purpose, before you depend on it.

## Everyday

| Task | Command (from `~/trading-analytics/deploy`) |
|---|---|
| Update by hand | `bash deploy.sh` |
| See what is running | `docker compose ps` |
| Follow the API's log | `docker compose logs -f api` |
| Restart everything | `docker compose restart` |
| Stop everything | `docker compose down` (data is kept; with a local database, `-v` would wipe it) |

## Troubleshooting

- **"Cannot reach the database" from deploy.sh:** the database firewall does not list this server's public IP (step A4), or the login or password in `deploy/.env` is wrong. Test by hand: `bash -c '. ./lib.sh; db_ping && echo ok'` from the `deploy` folder.
- **API container unhealthy and its log mentions SSL:** the server name in `DATABASE_URL` must be the exact name Azure shows (certificates are checked against it), and the line must end in `?ssl_ca=/etc/ssl/certs/ca-certificates.crt`.
- **The first build is killed or the server freezes:** it ran out of memory. Check swap is on (`swapon --show`), stop anything else (`docker compose stop`), then run `bash deploy.sh` again; builds go one at a time.
- **Browser says the connection timed out:** the ports are closed. On Azure check the VM's Networking tab lists inbound 80 and 443; on Oracle check the two ingress rules in Part B.
- **Certificate errors or a Caddy log full of ACME failures:** the two names do not point at the server yet, or the ports are closed. Check with `nslookup mytrading.duckdns.org`, fix, then `docker compose restart caddy`. Let's Encrypt rate-limits repeated failures, so fix the cause before retrying.
- **Dashboard loads but "Failed to fetch" or a CORS error:** `WEB_HOST` in `deploy/.env` must be exactly the address in the browser (no `https://`, no trailing slash), and the images must be rebuilt after changing it (`bash deploy.sh`).
- **Chrome shows "Dangerous" and "You just entered your password on a deceptive site":** that is Chrome's password-reuse check, not a server fault. The password typed matches one saved for another site, and a brand-new login page on a free DuckDNS name has no reputation yet. Use a password that is unique to this app, click **Site is legitimate**, and test the page in a private window without typing a password.
- **Locked out after wrong passwords:** the limit is 5 failures per email per 15 minutes. It clears by itself, and also when the API restarts.
- **The EA says WebRequest failed (error 4060 or 5203):** the URL is missing from MT5's allowed list, or has a trailing slash or a path.

## What this setup does and does not do

- Only ports 22, 80 and 443 are reachable on the server. The API is never published, only Caddy is. The managed database accepts connections from one IP address and only over TLS.
- HTTPS certificates renew themselves. The API and the page send security headers, and the API throttles logins using the real caller address supplied by Caddy.
- Passwords and secrets live only in `deploy/.env` on the server (it is git-ignored) and in the GitHub secrets you create. The public repository contains no real data.
- It is one small server: no automatic failover, and an update restarts the containers for a few seconds. For a personal portfolio and one trader's EA that is the right trade-off.
- Not covered: operating-system updates. Run `sudo apt update && sudo apt upgrade` occasionally (or enable `unattended-upgrades`).
