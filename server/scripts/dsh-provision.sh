#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 为一个用户准备独立 DSH 实例：建系统用户 + 独立 HOME + 独立端口 + 权限等级
# 用法：dsh-provision <email> [level 1|2|3]
set -eu

EMAIL="${1:?usage: dsh-provision <email> [level]}"
LEVEL="${2:-2}"
BASE=/srv/dsh-skel
PORTS=/etc/dsh/ports
mkdir -p "$PORTS"

SLUG=$(printf '%s' "$EMAIL" | sha1sum | cut -c1-8)
U="dsh_$SLUG"

# 0) 串行化：同一用户已有 provision 在跑时直接退出，避免 warming 刷新并发重复 cp/重启
exec 9>"/tmp/.dsh-provision-$U.lock"
if ! flock -n 9; then
  echo "[skip] $EMAIL 正在开通中（已有 provision 进程在跑）"
  exit 0
fi

# 1) 系统用户
if ! id "$U" >/dev/null 2>&1; then
  useradd -m -d "/home/$U" -s /bin/bash "$U"
  echo "[1] 创建系统用户 $U"
else
  echo "[1] 系统用户 $U 已存在"
fi
HOME_DIR="/home/$U"
# 无论新建还是复用，都确保家目录存在且属主正确（残留 root 属主会让 systemd 报 status=200/CHDIR）
mkdir -p "$HOME_DIR"
chown "$U:$U" "$HOME_DIR"
chmod 700 "$HOME_DIR"

# 2) 独立 .dsh
if [ ! -d "$HOME_DIR/.dsh" ]; then
  mkdir -p "$HOME_DIR/.dsh"/{sessions,attachments,storages,llm-deepseek}
  if [ -d "$BASE/profiles" ]; then
    cp -a "$BASE/profiles" "$HOME_DIR/.dsh/profiles"
  else
    cp -a /home/dsh/.dsh/profiles "$HOME_DIR/.dsh/profiles"
  fi
  chown -R "$U:$U" "$HOME_DIR/.dsh"
  echo "[2] 独立 .dsh 就绪"
else
  echo "[2] 独立 .dsh 已存在"
fi

chattr -i "$HOME_DIR/.dsh/profiles" 2>/dev/null || true
# 2.1) 普通用户禁用实验性自动审查与 Inspector（管理员保留自动审查）
PROF_PKG="$HOME_DIR/.dsh/profiles/web/package.json"
if [ -f "$PROF_PKG" ] && [ -f /usr/local/bin/dsh-strip-user-bundles.js ]; then
  node /usr/local/bin/dsh-strip-user-bundles.js "$PROF_PKG" || true
  chown "$U:$U" "$PROF_PKG" || true
fi

# 2.2) 普通用户 profile：每用户独立可写（插件市场安装、官方插件/连接器开关、创造模式插件都只落在自己的 HOME）
# 共享安装目录仍为 root 只读；启动前由 root-owned dsh-ordinary-profile.js 强制恢复安全守卫插件并清理被禁实验插件；
# 插件管理器 RPC 对普通用户禁止停用安全插件/安装被禁实验插件。`profiles` 父目录保持 root 所有，避免跨用户增删 profile。
PROFILE_DIR="$HOME_DIR/.dsh/profiles"
if [ -d "$PROFILE_DIR" ]; then
  chattr -i "$PROFILE_DIR" 2>/dev/null || true
  chown root:root "$PROFILE_DIR"
  chmod 755 "$PROFILE_DIR"
  if [ -d "$PROFILE_DIR/web" ]; then
    chown -R "$U:$U" "$PROFILE_DIR/web"
    find "$PROFILE_DIR/web" -type d -exec chmod u+rwx {} +
    find "$PROFILE_DIR/web" -type f -exec chmod u+rw {} +
  fi
fi
# pnpm 缓存与本地状态也必须归实例用户，否则插件安装无法写入自己的 store
for d in "$HOME_DIR/.cache" "$HOME_DIR/.local"; do
  [ -e "$d" ] && chown -R "$U:$U" "$d"
done

# 2.3) XFS project quota for new ordinary user home
if command -v xfs_quota >/dev/null 2>&1; then
  QID=$(id -u "$U")
  xfs_quota -x -c "project -s -p $HOME_DIR $QID" / >/dev/null 2>&1 || true
  xfs_quota -x -c "limit -p bsoft=1800m bhard=2g $QID" / >/dev/null 2>&1 || true
fi

# 3) 端口
if [ -f "$PORTS/$U" ]; then
  PORT=$(cat "$PORTS/$U")
  echo "[3] 端口沿用 $PORT"
else
  PORT=""
  for p in $(seq 3110 3199); do
    if ! grep -rqx "$p" "$PORTS" 2>/dev/null; then PORT=$p; break; fi
  done
  [ -n "$PORT" ] || { echo "端口池已满"; exit 1; }
  echo "$PORT" > "$PORTS/$U"
  echo "[3] 分配端口 $PORT"
fi
echo "$PORT" > "$HOME_DIR/.dsh-port"
chown "$U:$U" "$HOME_DIR/.dsh-port"

# 4) 权限等级 → DSH 沙箱模式 + 资源配额
case "$LEVEL" in
  1) MODE=read-only;   MEM=512M; CPU=100%  ;;
  3) MODE=workspace-write; MEM=1G; CPU=100% ;;
  *) MODE=workspace-write; MEM=512M; CPU=100%  ;;
esac
DROPIN="/etc/systemd/system/dsh-user@$U.service.d"
mkdir -p "$DROPIN"
cat > "$DROPIN/level.conf" <<EOF
[Service]
Environment=DSH_PERMISSION_MODE=$MODE
MemoryMax=$MEM
CPUQuota=$CPU
EOF
echo "$LEVEL" > "$HOME_DIR/.dsh-level"
chown "$U:$U" "$HOME_DIR/.dsh-level"
systemctl daemon-reload
echo "[4] 等级 L$LEVEL → DSH_PERMISSION_MODE=$MODE, MemoryMax=$MEM, CPUQuota=$CPU"

# 5) 映射表（email user port level）
grep -v "^$EMAIL " /etc/dsh/users.map > /tmp/.um 2>/dev/null || true
echo "$EMAIL $U $PORT $LEVEL" >> /tmp/.um
sort -u /tmp/.um -o /etc/dsh/users.map

# 5.1) 同步管理员插件治理快照（新用户默认跟随全局档位；失败不阻塞开通）
curl -fsS --max-time 3 -X POST http://127.0.0.1:8082/_internal/sync-plugin-policies >/dev/null 2>&1 || true

# 6) 启动
systemctl enable "dsh-user@$U.service" >/dev/null 2>&1 || true
systemctl restart "dsh-user@$U.service"
echo "[5] 实例已启动：dsh-user@$U.service (:$PORT)"
