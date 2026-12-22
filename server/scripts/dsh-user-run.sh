#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 单用户实例启动器（参数：系统用户名）
set -eu
U="${1:?usage: dsh-user-run.sh <unix-user>}"
PORT=$(cat "/home/$U/.dsh-port" 2>/dev/null || echo 3110)
HOST=dsh.your-domain.example
export HOME="/home/$U"
export DSH_HOME="/home/$U/.dsh"
export PATH=/usr/local/bin:/usr/bin:/bin
cd "/home/$U"
echo "dsh-user: user=$U port=$PORT"
# Root-owned startup guard: restore the shared safety plugin and strip forbidden bundles/rows
# from this user's own profile before DSH loads it. No shared files are written here.
node /usr/local/bin/dsh-ordinary-profile.js "$U"
exec /usr/local/bin/dsh web --host 127.0.0.1 --port "$PORT" --no-open \
  --trusted-host "$HOST" --trusted-host "$HOST:443" \
  --public-url "https://$HOST"
