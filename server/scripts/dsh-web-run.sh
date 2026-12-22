#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
export PATH=/usr/local/bin:/usr/bin:/bin
export HOME=/home/dsh
cd /home/dsh
PUB=$(cat /home/dsh/.dsh-public-url 2>/dev/null)
EXTRA=$(cat /home/dsh/.dsh-trusted-hosts 2>/dev/null | tr '\n' ' ')
ARGS=(web --host 127.0.0.1 --port 3080 --no-open)
for h in $EXTRA; do
  ARGS+=(--trusted-host "$h")
  ARGS+=(--trusted-host "$h:443")
done
[ -n "$PUB" ] && ARGS+=(--public-url "$PUB")
echo "dsh-web: user=$(id -un) public=${PUB:-listener} trusted=[$EXTRA]"
exec /usr/local/bin/dsh "${ARGS[@]}"
