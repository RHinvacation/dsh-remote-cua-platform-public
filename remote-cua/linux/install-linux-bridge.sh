#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# DSH Remote CUA — Linux X11 green bridge installer (per-user, no root required).
# Usage:
#   ./install-linux-bridge.sh --config /path/to/bridge.json [--display :0] [--xauthority ~/.Xauthority] [--no-systemd]
# Installs bridge/helper into ~/.local/share/dsh-cua-linux, stores config in
# ~/.config/dsh-cua-linux/bridge.json (0600), and creates a systemd --user service.
set -euo pipefail

SRC_DIR=$(cd "$(dirname "$0")" && pwd)
CONFIG_SRC=""
DISPLAY_VAL="${DISPLAY:-:0}"
XAUTH_VAL="${XAUTHORITY:-$HOME/.Xauthority}"
NO_SYSTEMD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --config) CONFIG_SRC="${2:-}"; shift 2 ;;
    --display) DISPLAY_VAL="${2:-}"; shift 2 ;;
    --xauthority) XAUTH_VAL="${2:-}"; shift 2 ;;
    --no-systemd) NO_SYSTEMD=1; shift ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
[ -n "$NODE_BIN" ] || { echo "node not found in PATH (Node.js 22+ required)" >&2; exit 1; }
for bin in xdotool xprop xwininfo ffmpeg; do
  command -v "$bin" >/dev/null 2>&1 || echo "warning: '$bin' not found; X11 helper needs xdotool, xprop, xwininfo and ffmpeg" >&2
done

INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/dsh-cua-linux"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/dsh-cua-linux"
CONFIG_DST="$CONFIG_DIR/bridge.json"
mkdir -p "$INSTALL_DIR" "$CONFIG_DIR"
install -m 755 "$SRC_DIR/linux-bridge.mjs" "$INSTALL_DIR/linux-bridge.mjs"
install -m 755 "$SRC_DIR/x11-helper.mjs" "$INSTALL_DIR/x11-helper.mjs"

if [ -z "$CONFIG_SRC" ]; then
  if [ -f "$CONFIG_DST" ]; then CONFIG_SRC="$CONFIG_DST"; else echo "no config: pass --config <bridge.json> (copy bridge.example.json and insert the pairing token)" >&2; exit 1; fi
fi
[ -f "$CONFIG_SRC" ] || { echo "config not found: $CONFIG_SRC" >&2; exit 1; }
"$NODE_BIN" - "$CONFIG_SRC" "$CONFIG_DST" "$INSTALL_DIR/x11-helper.mjs" "$DISPLAY_VAL" "$XAUTH_VAL" <<'NODE'
const fs = require('node:fs');
const [src, dst, helper, display, xauthority] = process.argv.slice(2);
let j;
try { j = JSON.parse(fs.readFileSync(src, 'utf8')); } catch (e) { console.error('invalid JSON config:', e.message); process.exit(1); }
if (!j.gateway || !j.device || !j.token) { console.error('config requires gateway, device, token'); process.exit(1); }
j.helper = helper;
j.display = j.display || display;
j.xauthority = j.xauthority || xauthority;
fs.writeFileSync(dst, JSON.stringify(j, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(dst, 0o600);
NODE
chmod 600 "$CONFIG_DST"
echo "Installed bridge/helper: $INSTALL_DIR"
echo "Config: $CONFIG_DST (0600)"
if [ "$NO_SYSTEMD" = "1" ]; then
  echo "Run: $NODE_BIN $INSTALL_DIR/linux-bridge.mjs --config $CONFIG_DST"
  exit 0
fi

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ] && [ -S "$XDG_RUNTIME_DIR/bus" ]; then
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
fi
command -v systemctl >/dev/null 2>&1 || { echo "systemctl not found; use --no-systemd or start manually" >&2; exit 1; }
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$UNIT_DIR"
UNIT="$UNIT_DIR/dsh-cua-linux-bridge.service"
cat > "$UNIT" <<UNIT
[Unit]
Description=DSH Remote CUA Linux X11 Green Bridge
After=graphical-session.target
PartOf=graphical-session.target

[Service]
Type=simple
ExecStart="$NODE_BIN" "$INSTALL_DIR/linux-bridge.mjs" --config "$CONFIG_DST"
Environment="DISPLAY=$DISPLAY_VAL"
Environment="XAUTHORITY=$XAUTH_VAL"
Restart=always
RestartSec=3
# Keep the bridge alive through transient gateway outages; systemd restarts if node exits.
KillSignal=SIGTERM
TimeoutStopSec=8

[Install]
WantedBy=default.target graphical-session.target
UNIT
systemctl --user daemon-reload
systemctl --user enable dsh-cua-linux-bridge.service
# Use restart (not enable --now): upgrades must reload the newly installed scripts.
systemctl --user restart dsh-cua-linux-bridge.service
sleep 2
systemctl --user --no-pager --lines=0 status dsh-cua-linux-bridge.service || true
echo "User service enabled: $UNIT"
echo "Logs: journalctl --user -u dsh-cua-linux-bridge.service -f"
