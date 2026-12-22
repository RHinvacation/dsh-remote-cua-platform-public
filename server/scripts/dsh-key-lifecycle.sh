#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 站长 key 的生命周期管理：与授权同生共死
# 用法：
#   dsh-key-lifecycle.sh set-master <sk-xxx>   # 存站长 key（root 600）
#   dsh-key-lifecycle.sh grant   <email>       # 把 key 注入该用户实例
#   dsh-key-lifecycle.sh revoke  <email>       # 删除该用户的 key 并重启
#   dsh-key-lifecycle.sh clear-master          # 删除站长 key，并清空所有用户
#   dsh-key-lifecycle.sh status                # 查看现状
set -eu

MASTER=/etc/dsh/master.key
KEYS=/etc/dsh/keys
MAP=/etc/dsh/users.map
mkdir -p "$KEYS" && chmod 700 "$KEYS"

unix_of() { awk -v e="$1" '$1==e {print $2}' "$MAP"; }

case "${1:-}" in
  set-master)
    KEY="${2:?usage: set-master <sk-xxx>}"
    umask 077
    printf '%s\n' "$KEY" > "$MASTER"
    chown root:root "$MASTER"; chmod 600 "$MASTER"
    echo "站长 key 已保存（root 600，${#KEY} 字符）"
    echo "提示：现在给已授权的用户跑 grant，才会真正下发"
    ;;

  grant)
    EMAIL="${2:?usage: grant <email>}"
    U=$(unix_of "$EMAIL"); [ -n "$U" ] || { echo "找不到 $EMAIL 的实例"; exit 1; }
    [ -f "$MASTER" ] || { echo "还没有站长 key，先 set-master"; exit 1; }
    umask 077
    printf 'DEEPSEEK_API_KEY=%s\n' "$(cat "$MASTER")" > "$KEYS/$U.env"
    chown root:root "$KEYS/$U.env"; chmod 600 "$KEYS/$U.env"
    systemctl restart "dsh-user@$U" 2>/dev/null || true
    echo "已给 $EMAIL ($U) 注入站长 key 并重启实例"
    ;;

  revoke)
    EMAIL="${2:?usage: revoke <email>}"
    U=$(unix_of "$EMAIL"); [ -n "$U" ] || { echo "找不到 $EMAIL 的实例"; exit 1; }
    rm -f "$KEYS/$U.env"
    systemctl stop "dsh-user@$U" 2>/dev/null || true
    echo "已删除 $EMAIL ($U) 的 key，并停止实例"
    ;;

  clear-master)
    rm -f "$MASTER"
    for f in "$KEYS"/*.env; do
      [ -f "$f" ] || continue
      u=$(basename "$f" .env)
      rm -f "$f"
      systemctl stop "dsh-user@$u" 2>/dev/null || true
      echo "  已清 $u"
    done
    echo "站长 key 已删除，所有用户实例已停（下次启动无 key）"
    ;;

  status)
    echo "=== 站长 key ==="
    if [ -f "$MASTER" ]; then
      echo "  已设置（${#MASTER} 文件存在，$(stat -c%s "$MASTER") 字节）"
    else
      echo "  未设置"
    fi
    echo "=== 各用户下发情况 ==="
    if ls "$KEYS"/*.env >/dev/null 2>&1; then
      for f in "$KEYS"/*.env; do
        u=$(basename "$f" .env)
        e=$(awk -v u="$u" '$2==u {print $1}' "$MAP")
        echo "  $e ($u) → 有 key"
      done
    else
      echo "  没有用户下发 key"
    fi
    ;;

  *)
    sed -n '2,10p' "$0"
    ;;
esac
