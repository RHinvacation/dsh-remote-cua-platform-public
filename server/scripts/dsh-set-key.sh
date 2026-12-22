#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 把用户的 API key 注入成实例的环境变量（不落进用户 HOME）
# 用法：dsh-set-key.sh <email> <api-key>
set -eu

EMAIL="${1:?usage: dsh-set-key.sh <email> <api-key>}"
APIKEY="${2:?api-key required}"

# 1) 找实例对应的 unix 用户
U=$(awk -v e="$EMAIL" '$1==e {print $2}' /etc/dsh/users.map)
[ -n "$U" ] || { echo "找不到 $EMAIL 的实例，先运行 dsh-provision.sh $EMAIL"; exit 1; }

# 2) 写 root-only 的环境文件（用户自己读不到）
install -d -m 700 -o root -g root /etc/dsh/keys
umask 077
cat > "/etc/dsh/keys/$U.env" <<EOF
DEEPSEEK_API_KEY=$APIKEY
EOF
chown root:root "/etc/dsh/keys/$U.env"
chmod 600 "/etc/dsh/keys/$U.env"

# 3) 重启实例让 systemd 读进去
systemctl restart "dsh-user@$U"

echo "已写入 /etc/dsh/keys/$U.env（root 600）并重启 dsh-user@$U"
sleep 3
PID=$(systemctl show -p MainPID --value "dsh-user@$U")
echo -n "进程环境检查: "
tr '\0' '\n' < "/proc/$PID/environ" 2>/dev/null | grep -q '^DEEPSEEK_API_KEY=' \
  && echo "DEEPSEEK_API_KEY 已注入 ✓" || echo "尚未注入（实例可能还在启动）"
echo -n "用户能否读密钥文件: "
su -s /bin/sh "$U" -c "cat /etc/dsh/keys/$U.env" 2>&1 | head -1
