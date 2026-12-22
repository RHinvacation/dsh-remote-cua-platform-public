#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# Minimal virtual X11 desktop for headless Linux servers: Xvfb + openbox + xterm.
# Installed and managed by systemd unit dsh-cua-x11.service.
set -euo pipefail
D="${1:-:99}"
export DISPLAY="$D"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/dsh-cua-runtime-$(id -u)}"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR" 2>/dev/null || true
unset XAUTHORITY

XVFB_PID=""
OPENBOX_PID=""
XTERM_PID=""
cleanup() {
  for p in "$XTERM_PID" "$OPENBOX_PID" "$XVFB_PID"; do
    if [ -n "$p" ]; then kill "$p" 2>/dev/null || true; fi
  done
}
trap cleanup EXIT
trap 'exit 0' TERM INT

Xvfb "$D" -screen 0 1280x800x24 -nolisten tcp -ac &
XVFB_PID=$!

# Wait until the display accepts X11 connections (usually < 1s).
for _ in $(seq 1 50); do
  if xwininfo -display "$D" -root >/dev/null 2>&1; then break; fi
  if ! kill -0 "$XVFB_PID" 2>/dev/null; then echo "[start-x11] Xvfb exited unexpectedly" >&2; exit 1; fi
  sleep 0.1
done

openbox >/dev/null 2>&1 &
OPENBOX_PID=$!
xterm -geometry 100x28+60+60 -bg '#0d1117' -fg '#e6edf3' -fa Monospace -fs 12 \
  -title 'DSH Remote CUA' -e bash &
XTERM_PID=$!

wait "$XVFB_PID"
