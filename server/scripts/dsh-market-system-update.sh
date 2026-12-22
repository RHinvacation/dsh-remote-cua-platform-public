#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# System-backend controlled update of the plugin market application and its pin.
#
# Usage (root only):
#   dsh-market-system-update.sh <version|latest> [--apply-existing] [--dry-run]
#
# Default: updates the shared base template /srv/dsh-skel and the admin-owned
# /etc/dsh-market/policy.json pin. Ordinary user profiles stay at their own
# previously provisioned version until --apply-existing is requested.
# --apply-existing updates admin + every ordinary profile in /etc/dsh/users.map
# one by one, each as its own Unix user with its own profile and pnpm store,
# and restarts the affected instances. No user update ever touches another
# user's profile, store, lockfile, or shared template.
set -euo pipefail

usage() {
  sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
}

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ] || [ $# -eq 0 ]; then
  usage
  exit 0
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "dsh-market-system-update: must be run as root" >&2
  exit 1
fi

TARGET="$1"
shift
APPLY_EXISTING=0
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --apply-existing) APPLY_EXISTING=1 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "unknown option: $arg" >&2; usage; exit 2 ;;
  esac
done

if [ "$TARGET" = "latest" ]; then
  SPEC="dshmarket@latest"
elif printf '%s' "$TARGET" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'; then
  SPEC="dshmarket@$TARGET"
else
  echo "invalid version: $TARGET" >&2
  exit 2
fi

POLICY_DIR=/etc/dsh-market
POLICY="$POLICY_DIR/policy.json"
SKEL=/srv/dsh-skel/profiles/web
HELPER=/usr/local/bin/dsh-ordinary-profile.js

if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] would update base template: cd $SKEL && pnpm add --save-exact $SPEC"
  echo "[dry-run] would update $POLICY pin dshmarket to installed version"
  if [ "$APPLY_EXISTING" = 1 ]; then
    echo "[dry-run] would update admin (/home/dsh) and each ordinary profile in /etc/dsh/users.map"
  fi
  exit 0
fi

# 1) Update the shared base template as root. Skeleton uses root's pnpm store
#    and stays root-owned; new users copy it and the startup helper rebinds
#    their own pnpm storeDir.
if [ ! -d "$SKEL" ] || [ ! -f "$SKEL/package.json" ]; then
  echo "base template missing: $SKEL" >&2
  exit 1
fi
cd "$SKEL"
pnpm add --save-exact "$SPEC"
ACTUAL="$(node -p 'require("/srv/dsh-skel/profiles/web/node_modules/dshmarket/package.json").version')"
chown -R root:root /srv/dsh-skel
chmod -R u+rwX,go+rX,go-w /srv/dsh-skel

# 2) Atomically update the admin-owned policy pin. selfUpdate stays disabled:
#    the marketplace UI cannot change dshmarket itself; only this backend path can.
mkdir -p "$POLICY_DIR"
chown root:root "$POLICY_DIR"
chmod 755 "$POLICY_DIR"
node - "$POLICY" "$ACTUAL" <<'NODE'
const fs = require('node:fs');
const [file, version] = process.argv.slice(2);
let doc = {};
try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
if (!doc || typeof doc !== 'object' || Array.isArray(doc)) doc = {};
doc.selfUpdate = false;
doc.pins = (doc.pins && typeof doc.pins === 'object' && !Array.isArray(doc.pins)) ? doc.pins : {};
doc.pins.dshmarket = version;
const tmp = file + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n', { mode: 0o644 });
fs.renameSync(tmp, file);
NODE
chown root:root "$POLICY"
chmod 644 "$POLICY"
echo "base template dshmarket updated to $ACTUAL; policy pin set ($POLICY)"

# 3) Optional explicit rollout to existing profiles. Each target runs as its own
#    Unix user against its own HOME/DSH_HOME and own pnpm store.
if [ "$APPLY_EXISTING" = 1 ]; then
  if [ -d /home/dsh/.dsh/profiles/web ]; then
    sudo -u dsh env HOME=/home/dsh DSH_HOME=/home/dsh/.dsh sh -c 'cd /home/dsh/.dsh/profiles/web && pnpm add --save-exact "$1"' _ "$SPEC"
    systemctl restart dsh-web
    echo "updated admin profile to $SPEC"
  fi
  if [ -f /etc/dsh/users.map ]; then
    while read -r EMAIL U PORT LEVEL; do
      [ -n "${U:-}" ] || continue
      [ -d "/home/$U/.dsh/profiles/web" ] || continue
      sudo -u "$U" env HOME="/home/$U" DSH_HOME="/home/$U/.dsh" sh -c 'cd "$HOME/.dsh/profiles/web" && pnpm add --save-exact "$1"' _ "$SPEC"
      sudo -u "$U" env HOME="/home/$U" DSH_HOME="/home/$U/.dsh" node "$HELPER" "$U"
      systemctl restart "dsh-user@$U.service" || true
      echo "updated ordinary profile $U to $SPEC"
    done < /etc/dsh/users.map
  fi
fi
