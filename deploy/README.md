# Deploy: vvsdigital.micromaxonline.uk

Server `169.58.20.21`, user `maqmalak`, bench `/home/maqmalak/frappe-bench` (shared with the sugarcane site when it is already there).

| File | Where it runs | What it does |
|---|---|---|
| `export-data.sh` | development machine | Backs up the `consultant` site with files into `~/vvsdigital-data-<date>` and prints the copy command. |
| `install-production.sh` | production server (Ubuntu 24.04) | Installs everything, restores the data, and sets up nginx, supervisor, SSL, the firewall and the nightly backup. |
| `set-passwords.sh` | production server | Gives every user one password (asked when run, never stored). Then re-run the installer only with `DEMO_PASSWORDS=keep`. |
| `backup.sh` | production server (cron) | Nightly backup with files, kept 14 days; copies off the server when `REMOTE` is set. |

## Steps

1. **Push the app** so the server can fetch it: `git -C apps/pakistan_tax_consultancy push origin main`.
   If the repository is private, give the server read access (a deploy key, or `APP_REPO=https://<token>@github.com/...`).
2. **DNS:** `vvsdigital.micromaxonline.uk` → `169.58.20.21` (Cloudflare proxy is fine; set it to *DNS only* if the SSL step fails).
3. **Export the data** (development machine): `bash apps/pakistan_tax_consultancy/deploy/export-data.sh`
4. **Copy to the server** with the `rsync` command it prints, and copy this `deploy` folder too (or clone the repo).
5. **Install** (on the server, as the bench user with sudo, not root):
   ```bash
   RESTORE_DIR=~/vvsdigital-data-<date> LETSENCRYPT_EMAIL=you@yourdomain.com bash install-production.sh
   ```
6. **Delete the data folder** from both machines; it holds the site's encryption key and stored secrets.

Options (environment variables): `SITE`, `EXTRA_DOMAINS`, `APT_UPGRADE=0`, `SSL=0`, `DEMO_PASSWORDS=keep`, `BENCH_NAME`, `ENABLE_UFW=0`, and the pinned
versions (`FRAPPE_BRANCH`, `ERPNEXT_BRANCH`, `CRM_REF`, `WHATSAPP_REF`, `FLOW_REF`). The script can be re-run.

Passwords (MariaDB root, and this site's VVS_ADMIN_PASSWORD / VVS_DEMO_PASSWORD) are generated on the server into `~/.frappe-install-secrets`.

## Help centre videos

The manuals and the PDF guides are in git. The 13 videos (about 28 MB) are not: copy them to the server once, and again
after they are re-recorded (`scripts/help/record_videos.js`):

```bash
rsync -av --mkpath apps/pakistan_tax_consultancy/pakistan_tax_consultancy/public/downloads/videos/ \
  maqmalak@169.58.20.21:~/frappe-bench/apps/pakistan_tax_consultancy/pakistan_tax_consultancy/public/downloads/videos/
```

A video appears in the Help centre as soon as its file is there; no restart needed.

After the install, follow the "Next" list the script prints and `GO_LIVE.md`.

## Ask VVS runs on Frappe's built-in Flow (since 2026-12-08)

Frappe v16.63 ships Flow (AI agents) inside the framework, plus a built-in MCP server (System Settings → AI Agents).
Ask VVS used Ask ALYF, then briefly the standalone `frappe_flow` app; both are removed by the installer when found.

**Upgrading a server that is still on Frappe v16.34** (the installer does not move Frappe on a bench other sites use):
back up every site, `git -C apps/<app> pull --ff-only upstream version-16` for frappe, erpnext (and hrms/payments if
present), update helpdesk/crm/insights to their latest `main` if installed, `bench setup requirements`, `bench build`,
then `bench --site <each site> migrate`. Re-run this installer afterwards for the flow-server supervisor program.

After the upgrade:

1. Desk → **Flow**: connect an AI provider (OpenAI key) and choose a chat model.
2. `bench --site <site> migrate`: creates the **Ask VVS** (read-only) and **Ask VVS Agent** agents, limited to the
   *Ask VVS User* role. Flow itself admits only *Flow User*s; the Team page switch gives both roles.
3. The `flow-server` daemon must run (supervisor program `<bench>-flow-server`, added by the installer).
4. Optional MCP for Claude and other AI clients: System Settings → **AI Agents** → Enable MCP, and OAuth Settings →
   allow dynamic client registration. Connector URL: `https://<site>/api/v2/mcp`.

Tax clients never reach Flow: they have neither role.
