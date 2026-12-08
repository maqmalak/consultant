#!/usr/bin/env bash
# =====================================================================================================================
#  VVS Digital — update the EXISTING production bench to the code tested on development (2026-12-08)
#
#    • Frappe v16.63.2 (built-in Flow + MCP), ERPNext and the other Frappe apps pinned to the exact commits tested
#    • pakistan_tax_consultancy: latest `main` (Ask VVS on the built-in Flow + Claude, Connections tabs, Desk tiles,
#      "What the client told us" from the questionnaire, simulator, admin-only setup search …)
#    • Ask ALYF uninstalled from every site and removed from the bench; the old standalone Flow app detached/removed
#    • flow-server daemon added to supervisor (Ask VVS turns run there)
#
#  The bench is SHARED (vvsdigital + the other sites on it): every site is backed up, put in maintenance mode, and
#  migrated. Run on the server as the bench user (with sudo), NOT as root:
#
#      bash update-production.sh                 # shows the plan, asks you to type UPGRADE
#      YES=1 bash update-production.sh           # no question (e.g. inside tmux/screen — recommended: it takes a while)
#
#  Options: SITE, BENCH_NAME, BACKUP_FILES=0 (database-only backups), ENABLE_MCP=1 (switch on the MCP server for SITE),
#  APP_BRANCH (default main), RESUME=<rollback folder of a failed run>. Pinned refs can be overridden: REF_frappe=…, REF_erpnext=… A log goes to ~/update-vvsdigital-*.log.
#  On failure the sites stay in maintenance mode and the script prints how to roll back.
# =====================================================================================================================
set -Eeuo pipefail

FRAPPE_USER="${FRAPPE_USER:-maqmalak}"
HOME_DIR="${HOME_DIR:-/home/maqmalak}"
BENCH_NAME="${BENCH_NAME:-frappe-bench}"
BENCH_DIR="${HOME_DIR}/${BENCH_NAME}"
SITE="${SITE:-vvsdigital.micromaxonline.uk}"
APP_REPO="${APP_REPO:-https://github.com/maqmalak/consultant.git}"
APP_BRANCH="${APP_BRANCH:-main}"
BACKUP_FILES="${BACKUP_FILES:-1}"
ENABLE_MCP="${ENABLE_MCP:-0}"
YES="${YES:-0}"
RESUME="${RESUME:-}"   # an earlier run's rollback folder: continue a failed run (skips backups, maintenance, Ask ALYF removal)
NODE_VERSION="${NODE_VERSION:-24}"

# app | repository | commit — the public release commits the development bench runs (frappe v16.63.2, erpnext v16.62.0, hrms v16.60.2 …).
# Only apps already on the server's bench are updated; nothing new is installed.
PINNED=(
	"frappe|https://github.com/frappe/frappe|${REF_frappe:-691443faab06a0f8743487fc80386f1755eb7cad}"
	"erpnext|https://github.com/frappe/erpnext|${REF_erpnext:-76df2a3f07707d8741862b28f2dfa18078763580}"
	"hrms|https://github.com/frappe/hrms|${REF_hrms:-81ab63c79fcbc8e0129dd24b9d25c75d9302bafd}"
	"payments|https://github.com/frappe/payments|${REF_payments:-b51f7a9887e1182d114598f0b8ab3ff06150ca0e}"
	"helpdesk|https://github.com/frappe/helpdesk|${REF_helpdesk:-0503116a499ed38fcf290c3f270753f1fdd0c6ad}"
	"crm|https://github.com/frappe/crm|${REF_crm:-0adc6715d79b7647d1bcecf41f5d2cf928253b4b}"
	"whatsapp|https://github.com/frappe/whatsapp|${REF_whatsapp:-dacd69d6da0c758593bfc5f3dc7007b3fdd246d1}"
	"insights|https://github.com/frappe/insights|${REF_insights:-c9af45de73b3c71de053f33f78629407a2943bb3}"
)
KNOWN_APPS=" frappe erpnext hrms payments helpdesk crm whatsapp insights pakistan_tax_consultancy ask_alyf flow "

STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="${HOME_DIR}/update-vvsdigital-${STAMP}.log"
ROLLBACK="${RESUME:-${HOME_DIR}/vvsdigital-update-rollback-${STAMP}}"

exec > >(tee -a "$LOG") 2>&1
STEP=0
step() { STEP=$((STEP + 1)); printf '\n\033[1;36m══ %02d · %s\033[0m\n' "$STEP" "$*"; }
info() { printf '   \033[0;32m✓\033[0m %s\n' "$*"; }
warn() { printf '   \033[0;33m!\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31m✗ %s\033[0m\n' "$*"; rollback_help; exit 1; }
rollback_help() {
	[ -d "$ROLLBACK" ] || return 0
	cat <<HELP

   The sites are still in MAINTENANCE MODE. To roll back:
     1. each app back to its old commit:  see ${ROLLBACK}/commits.txt
        (git -C apps/<app> fetch --depth=1 <repo> <commit> && git -C apps/<app> checkout --detach FETCH_HEAD)
        Ask ALYF / the standalone Flow app: their old folders are in ${ROLLBACK}/apps/ (move them back into apps/)
     2. bench setup requirements && bench build --production
     3. restore each site from the backups listed in ${ROLLBACK}/backups.txt:
        bench --site <site> restore <database.sql.gz> --with-public-files <files.tar> --with-private-files <private-files.tar>
     4. bench --site <site> set-maintenance-mode off ; sudo supervisorctl restart all
   Log: ${LOG}
HELP
}
trap 'die "Failed at line $LINENO (step $STEP)."' ERR

export PATH="${HOME_DIR}/.local/bin:${PATH}"
export NVM_DIR="${HOME_DIR}/.nvm"
if [ -s "$NVM_DIR/nvm.sh" ]; then set +u; . "$NVM_DIR/nvm.sh"; nvm use "$NODE_VERSION" >/dev/null 2>&1 || true; set -u; fi

[ "$(id -u)" -ne 0 ] || die "Run as ${FRAPPE_USER}, not root."
[ -d "$BENCH_DIR/apps/frappe" ] || die "No bench at ${BENCH_DIR}."
cd "$BENCH_DIR"
[ -d "sites/${SITE}" ] || die "Site ${SITE} is not on this bench."
if [ -n "$RESUME" ]; then [ -f "$RESUME/commits.txt" ] || die "RESUME=${RESUME} is not a rollback folder of an earlier run."; fi

mapfile -t SITES < <(find sites -mindepth 2 -maxdepth 2 -name site_config.json -printf '%h\n' | xargs -n1 basename | sort)
apps_of() { { bench --site "$1" list-apps 2>/dev/null || true; } | awk '{print $1}'; }
ref_of() { git -C "apps/$1" rev-parse HEAD 2>/dev/null || echo "?"; }

# ------------------------------------------------------------------------------------------------ 1. plan
step "Plan"
printf '   bench %s · %d sites: %s\n' "$BENCH_DIR" "${#SITES[@]}" "${SITES[*]}"
declare -A SITE_APPS
for s in "${SITES[@]}"; do SITE_APPS[$s]="$(apps_of "$s" | tr '\n' ' ')"; printf '   %-34s %s\n' "$s" "${SITE_APPS[$s]}"; done
echo
for entry in "${PINNED[@]}"; do
	IFS='|' read -r app _repo ref <<<"$entry"
	[ -d "apps/$app" ] || continue
	now="$(ref_of "$app")"
	if [ "$now" = "$ref" ]; then info "$app already at ${ref:0:10}"; else printf '   → %-10s %s → %s\n' "$app" "${now:0:10}" "${ref:0:10}"; fi
done
printf '   → %-10s latest %s from %s\n' pakistan_tax_consultancy "$APP_BRANCH" "$APP_REPO"
for a in ask_alyf flow; do
	users=""; for s in "${SITES[@]}"; do grep -qw "$a" <<<"${SITE_APPS[$s]}" && users+="$s "; done
	[ -d "apps/$a" ] || [ -n "$users" ] && printf '   → remove %-9s (installed on: %s)\n' "$a" "${users:-no site}"
done
others=""; for d in apps/*/; do a="$(basename "$d")"; [[ "$KNOWN_APPS" == *" $a "* ]] || others+="$a "; done
[ -z "$others" ] || warn "other apps on this bench are NOT updated and must work with Frappe v16.63: ${others}"
free_gb="$(df -BG --output=avail "$BENCH_DIR" | tail -1 | tr -dc 0-9)"
[ "${free_gb:-0}" -ge 5 ] || warn "only ${free_gb} GB free disk — backups and the build need room"
echo
echo "   Every site is backed up, set to maintenance mode (visitors see a maintenance page) and migrated."
if [ "$YES" != "1" ]; then
	read -r -p "   Type UPGRADE to continue: " answer
	[ "$answer" = "UPGRADE" ] || { echo "   Nothing changed."; exit 0; }
fi

if [ -n "$RESUME" ]; then
	step "Resuming the run of ${RESUME}: backups, maintenance mode and Ask ALYF removal were done then"
	STEP=4
else
# ------------------------------------------------------------------------------------------------ 2. rollback info + backups
step "Rollback information and backups"
mkdir -p "$ROLLBACK/apps"
for d in apps/*/; do a="$(basename "$d")"; printf '%s %s %s\n' "$a" "$(ref_of "$a")" "$(git -C "$d" remote get-url upstream 2>/dev/null || git -C "$d" remote get-url origin 2>/dev/null || echo -)"; done > "$ROLLBACK/commits.txt"
env/bin/pip freeze > "$ROLLBACK/pip-freeze.txt"
cp sites/common_site_config.json "$ROLLBACK/"
info "commits, pip freeze and common_site_config.json → ${ROLLBACK}"
: > "$ROLLBACK/backups.txt"
touch "$ROLLBACK/.backup-start"
for s in "${SITES[@]}"; do
	if [ "$BACKUP_FILES" = "1" ]; then bench --site "$s" backup --with-files; else bench --site "$s" backup; fi
	find "sites/$s/private/backups" -type f -newer "$ROLLBACK/.backup-start" -printf "$s  %p\n" >> "$ROLLBACK/backups.txt"
	info "backed up $s"
done

# ------------------------------------------------------------------------------------------------ 3. maintenance
step "Maintenance mode on, background jobs stopped"
for s in "${SITES[@]}"; do bench --site "$s" set-maintenance-mode on; done
# keep Redis running (migrate needs it); stop web and workers so no request or job runs half-updated code
sudo supervisorctl stop "${BENCH_NAME}-web:" "${BENCH_NAME}-workers:" 2>/dev/null || warn "could not stop the web/worker groups by name — check: sudo supervisorctl status"
sudo supervisorctl stop "${BENCH_NAME}-flow-server" 2>/dev/null || true

# ------------------------------------------------------------------------------------------------ 4. Ask ALYF / old Flow off
step "Uninstall Ask ALYF and detach the standalone Flow app (still on the old Frappe, where they last worked)"
for s in "${SITES[@]}"; do
	if grep -qw ask_alyf <<<"${SITE_APPS[$s]}"; then
		if [ -d apps/ask_alyf ] && bench --site "$s" uninstall-app ask_alyf --yes --no-backup; then info "Ask ALYF uninstalled from $s"
		else bench --site "$s" remove-from-installed-apps ask_alyf; warn "Ask ALYF only unlisted on $s (its tables stay; harmless)"; fi
	fi
	if grep -qw flow <<<"${SITE_APPS[$s]}"; then
		bench --site "$s" remove-from-installed-apps flow
		bench --site "$s" mariadb <<<"update \`tabModule Def\` set app_name='frappe' where name='Flow'"
		info "standalone Flow detached from $s (Frappe's built-in Flow takes over its tables on migrate)"
	fi
done
for a in ask_alyf flow; do
	if [ -d "apps/$a" ]; then
		env/bin/pip uninstall -y "$a" >/dev/null 2>&1 || true
		mv "apps/$a" "$ROLLBACK/apps/$a"
		sed -i "/^${a}\$/d" sites/apps.txt
		info "$a removed from the bench (kept in ${ROLLBACK}/apps/$a)"
	fi
done

fi  # RESUME

# ------------------------------------------------------------------------------------------------ 5. code
step "Update the code"
for entry in "${PINNED[@]}"; do
	IFS='|' read -r app repo ref <<<"$entry"
	[ -d "apps/$app" ] || continue
	[ "$(ref_of "$app")" = "$ref" ] && continue
	if [ -n "$(git -C "apps/$app" status --porcelain --untracked-files=no)" ]; then
		git -C "apps/$app" stash push -m "before vvsdigital update ${STAMP}" >/dev/null
		warn "$app had local changes — stashed (git -C apps/$app stash list)"
	fi
	git -C "apps/$app" fetch --depth=1 "$repo" "$ref"
	git -C "apps/$app" checkout -q --detach FETCH_HEAD
	info "$app → ${ref:0:10}"
done
if [ -n "$(git -C apps/pakistan_tax_consultancy status --porcelain --untracked-files=no)" ]; then
	git -C apps/pakistan_tax_consultancy stash push -m "before vvsdigital update ${STAMP}" >/dev/null
	warn "pakistan_tax_consultancy had local changes — stashed"
fi
git -C apps/pakistan_tax_consultancy fetch "$APP_REPO" "$APP_BRANCH"
# untracked files (e.g. a copied script, bench-made symlinks) that the new commit would overwrite → rollback folder
while IFS= read -r f; do
	p="apps/pakistan_tax_consultancy/$f"
	if [ -e "$p" ] || [ -L "$p" ]; then
		mkdir -p "$ROLLBACK/untracked/$(dirname "$f")"
		mv "$p" "$ROLLBACK/untracked/$f"
		warn "moved untracked $f → ${ROLLBACK}/untracked/ (it is in the new commit)"
	fi
done < <(comm -23 <(git -C apps/pakistan_tax_consultancy ls-tree -r --name-only FETCH_HEAD | sort) \
                  <(git -C apps/pakistan_tax_consultancy ls-tree -r --name-only HEAD | sort))
git -C apps/pakistan_tax_consultancy checkout -q -B "$APP_BRANCH" FETCH_HEAD
info "pakistan_tax_consultancy → $(git -C apps/pakistan_tax_consultancy log -1 --format='%h %s')"

# ------------------------------------------------------------------------------------------------ 6. requirements + build
step "Python and Node requirements, build"
bench setup requirements
# Frappe's Flow (frappe-flow → litellm) pulls older click / python-dotenv; Frappe needs these
env/bin/pip install -q "click~=8.4.1" "python-dotenv>=1.2.2"
env/bin/pip check || warn "pip check reports a conflict (google-genai vs google-auth is known and harmless)"
if [ -d apps/helpdesk/desk ]; then (cd apps/helpdesk/desk && yarn install --frozen-lockfile 2>/dev/null || yarn install); fi
bench build --production

# ------------------------------------------------------------------------------------------------ 7. migrate
step "Migrate every site"
for s in "${SITES[@]}"; do
	bench --site "$s" migrate || die "migrate failed on $s (earlier sites are migrated; this and later ones are not)"
	info "migrated $s"
done
if [ "$ENABLE_MCP" = "1" ]; then
	bench --site "$SITE" execute frappe.db.set_single_value --args '["System Settings", "enable_mcp", 1]'
	bench --site "$SITE" execute frappe.db.set_single_value --args '["OAuth Settings", "enable_dynamic_client_registration", 1]'
	info "MCP on: https://${SITE}/api/v2/mcp"
fi

# ------------------------------------------------------------------------------------------------ 8. flow-server + restart
step "flow-server, restart, maintenance off"
# Flow's tool callbacks go to the bench's web server on 127.0.0.1:<webserver_port> with the site in a header, which
# gunicorn honours — so no flow_server_url is needed here (only the development bench sets one).
sudo tee "/etc/supervisor/conf.d/${BENCH_NAME}-flow-server.conf" >/dev/null <<SUP
[program:${BENCH_NAME}-flow-server]
command=${BENCH_DIR}/env/bin/python -m frappe.utils.bench_helper frappe flow-server serve
directory=${BENCH_DIR}/sites
user=${FRAPPE_USER}
autostart=true
autorestart=true
stopwaitsecs=10
stdout_logfile=${BENCH_DIR}/logs/flow-server.log
stderr_logfile=${BENCH_DIR}/logs/flow-server.error.log
SUP
sudo supervisorctl reread && sudo supervisorctl update
sudo supervisorctl restart all || warn "a process did not start — see: sudo supervisorctl status, and ${BENCH_DIR}/logs/"
bench flow-server setup || warn "flow-server setup failed — see ${BENCH_DIR}/logs/flow-server.error.log"
for s in "${SITES[@]}"; do bench --site "$s" set-maintenance-mode off; done
sudo nginx -t && sudo systemctl reload nginx
sudo supervisorctl status || true

# ------------------------------------------------------------------------------------------------ 9. check
step "Check"
bench version || true
code="$(curl -s -o /dev/null -w '%{http_code}' "https://${SITE}/api/method/ping" || true)"
[ "$code" = "200" ] && info "https://${SITE} answers (ping 200)" || warn "https://${SITE}/api/method/ping returned ${code}"
bench flow-server status || warn "flow-server is not answering"
trap - ERR
cat <<NEXT

   Done. Rollback information: ${ROLLBACK}   Log: ${LOG}

   Next (in the browser, as Administrator on https://${SITE}/desk):
     1. Flow → Flow Provider "anthropic": paste the Anthropic API key, tick Enabled, save.
        (Model "Claude Opus 5.5" and the Ask VVS agents are created by the migrate. Leave "thinking level" empty.)
     2. Portal → Team: switch on Ask VVS for the staff who should use it.
     3. Hard-refresh the portal (Ctrl+Shift+R) and ask Ask VVS "how many tax returns per stage?".
     4. Optional: ENABLE_MCP=1 re-run, or System Settings → AI Agents → Enable MCP (connector: https://${SITE}/api/v2/mcp).
     5. When everything works for a few days, delete ${ROLLBACK} and the old backups.
NEXT
