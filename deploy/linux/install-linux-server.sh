#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# DSH Remote CUA Bridge - Linux Server 一键部署脚本（受控端 Bridge + 可选虚拟 X11 桌面）
# 适用：Ubuntu / Debian / Ubuntu Server / UOS 等 Linux；需 root（sudo）。
# 默认安装为 systemd 系统服务 dsh-cua-linux-bridge.service；
# 无可用 X11 桌面时自动部署 Xvfb + openbox + xterm 虚拟桌面（dsh-cua-x11.service）。
# 用法：
#   sudo bash install-linux-server.sh --gateway 'wss://your-domain.example/device-gw' \
#        --device 'linux-server-01' --token '<pairing-token>'
# 或使用环境变量 DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN。
set -euo pipefail

GATEWAY="${DSH_GATEWAY:-}"
DEVICE="${DSH_DEVICE:-}"
TOKEN="${DSH_TOKEN:-}"
DISPLAY_NUM=":99"
XAUTHORITY_PATH=""
WITH_XVFB="auto"
SERVICE_USER=""
SKIP_DEPS=0
INSTALL_DIR="/opt/dsh-cua-bridge"
CONFIG_DIR="/etc/dsh-cua-bridge"
CONFIG="$CONFIG_DIR/bridge.json"
BRIDGE_UNIT="dsh-cua-linux-bridge.service"
X11_UNIT="dsh-cua-x11.service"

usage() {
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  cat <<'EOF'

选项：
  --gateway URL       云端设备网关（wss://<domain>/device-gw）
  --device ID         设备 ID（在控制台添加受控设备时生成）
  --token TOKEN       一次性配对 token（不要泄露）
  --display :N        虚拟/原生 X11 显示号，默认 :99
  --xauthority FILE   原生 X11 的 Xauthority 文件；提供后不启动虚拟桌面
  --no-xvfb           不启动 Xvfb 虚拟桌面，使用 --display/--xauthority 连接已有 X11
  --with-xvfb         即使提供了 DISPLAY 也强制启用虚拟桌面（默认无 Xauthority 时启用）
  --user USER         运行 Bridge/X11 的 Linux 用户（默认 sudo 的普通用户，否则 ubuntu，否则创建 dshcua）
  --skip-deps         不自动安装系统依赖（依赖已齐全时使用）
  -h, --help          显示本帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --gateway) GATEWAY="${2:-}"; shift 2 ;;
    --device) DEVICE="${2:-}"; shift 2 ;;
    --token) TOKEN="${2:-}"; shift 2 ;;
    --display) DISPLAY_NUM="${2:-}"; shift 2 ;;
    --xauthority) XAUTHORITY_PATH="${2:-}"; shift 2 ;;
    --user) SERVICE_USER="${2:-}"; shift 2 ;;
    --with-xvfb) WITH_XVFB="1"; shift ;;
    --no-xvfb) WITH_XVFB="0"; shift ;;
    --skip-deps) SKIP_DEPS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "[失败] 未知参数：$1（使用 --help 查看用法）" >&2; exit 2 ;;
  esac
done

fail() { echo "[失败] $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "请使用 root / sudo 运行本脚本。"
command -v systemctl >/dev/null 2>&1 || fail "需要 systemd（未找到 systemctl）。"
[ -n "$GATEWAY" ] && [ -n "$DEVICE" ] && [ -n "$TOKEN" ] || fail "缺少配对信息：请传入 --gateway/--device/--token，或设置 DSH_GATEWAY/DSH_DEVICE/DSH_TOKEN。"
case "$GATEWAY" in ws://*|wss://*) ;; *) fail "gateway 必须以 wss:// 开头（本地调试可为 ws://）。" ;; esac
[[ "$DEVICE" =~ ^[A-Za-z0-9._-]+$ ]] || fail "device 只能包含字母、数字、点、下划线、短横线。"
case "$DISPLAY_NUM" in :[0-9]*) ;; *) fail "--display 必须类似 :99。" ;; esac

if [ "$WITH_XVFB" = "auto" ]; then
  if [ -n "$XAUTHORITY_PATH" ]; then WITH_XVFB="0"; else WITH_XVFB="1"; fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for f in linux-bridge.mjs x11-helper.mjs start-x11.sh; do
  [ -f "$SCRIPT_DIR/$f" ] || fail "发布包缺少文件：$f（请完整解压 Linux 发布包后运行本脚本）"
done

echo "[DSH] 检查运行依赖 ..."
MISSING=()
for c in node xdotool xprop xwininfo ffmpeg; do command -v "$c" >/dev/null 2>&1 || MISSING+=("$c"); done
NODE_OK=0
if command -v node >/dev/null 2>&1; then
  if node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then NODE_OK=1; fi
fi
[ "$NODE_OK" = "1" ] || MISSING+=("node>=22")
if [ "$WITH_XVFB" = "1" ]; then
  for c in Xvfb openbox xterm; do command -v "$c" >/dev/null 2>&1 || MISSING+=("$c"); done
fi

if [ "${#MISSING[@]}" -gt 0 ]; then
  if [ "$SKIP_DEPS" = "1" ]; then
    fail "缺少依赖：${MISSING[*]}（已指定 --skip-deps，未自动安装）。"
  fi
  echo "[DSH] 正在安装缺失依赖：${MISSING[*]} ..."
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y -qq
    apt-get install -y -qq curl ca-certificates xdotool x11-utils x11-xserver-utils ffmpeg
    if [ "$WITH_XVFB" = "1" ]; then apt-get install -y -qq xvfb openbox xterm; fi
    if [ "$NODE_OK" != "1" ]; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
      apt-get install -y -qq nodejs
    fi
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y curl ca-certificates xdotool xorg-x11-utils ffmpeg
    if [ "$WITH_XVFB" = "1" ]; then dnf install -y xorg-x11-server-Xvfb openbox xterm; fi
    if [ "$NODE_OK" != "1" ]; then
      curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
      dnf install -y nodejs
    fi
  else
    fail "未识别的包管理器，请手动安装：${MISSING[*]}"
  fi
fi

for c in node xdotool xprop xwininfo ffmpeg; do command -v "$c" >/dev/null 2>&1 || fail "仍缺少命令：$c"; done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || fail "需要 Node.js 22+（当前：$(node -v 2>/dev/null || echo 未安装)）。"
if [ "$WITH_XVFB" = "1" ]; then
  for c in Xvfb openbox xterm; do command -v "$c" >/dev/null 2>&1 || fail "仍缺少命令：$c"; done
fi
NODE_BIN="$(command -v node)"

# 运行用户：默认使用调用 sudo 的普通用户，其次 ubuntu，否则创建专用 dshcua 用户
if [ -z "$SERVICE_USER" ]; then
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ] && id "$SUDO_USER" >/dev/null 2>&1; then
    SERVICE_USER="$SUDO_USER"
  elif id ubuntu >/dev/null 2>&1; then
    SERVICE_USER="ubuntu"
  else
    SERVICE_USER="dshcua"
  fi
fi
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  if [ "$SERVICE_USER" = "dshcua" ]; then
    echo "[DSH] 创建专用运行用户 dshcua ..."
    useradd --system --create-home --home-dir /var/lib/dshcua --shell /bin/bash dshcua
  else
    fail "指定的运行用户不存在：$SERVICE_USER"
  fi
fi
SVC_GROUP="$(id -gn "$SERVICE_USER")"
SVC_HOME="$(getent passwd "$SERVICE_USER" | cut -d: -f6)"
[ -n "$SVC_HOME" ] && [ -d "$SVC_HOME" ] || fail "无法确定运行用户 $SERVICE_USER 的家目录。"
[ "$SERVICE_USER" != "root" ] || echo "[提示] 正在使用 root 运行 Bridge；建议使用普通用户（--user <user>）降低权限。"

# 如果已有原生 X11 且使用虚拟桌面，需避免与已有 X server 抢占同一显示号
if [ "$WITH_XVFB" = "1" ]; then
  if xwininfo -display "$DISPLAY_NUM" -root >/dev/null 2>&1; then
    if ! systemctl is-active --quiet "$X11_UNIT" 2>/dev/null; then
      fail "显示 $DISPLAY_NUM 已被其他 X 服务占用。请改用 --display :98（或另一个空闲显示号），或使用 --no-xvfb 连接已有 X11。"
    fi
  fi
fi

TS="$(date +%Y%m%d-%H%M%S)"
if [ -f "/etc/systemd/system/$BRIDGE_UNIT" ] || [ -f "$CONFIG" ] || [ -f "/etc/systemd/system/$X11_UNIT" ]; then
  BACKUP_DIR="/var/backups/dsh-cua-deploy-$TS"
  mkdir -p "$BACKUP_DIR"
  for f in "/etc/systemd/system/$BRIDGE_UNIT" "/etc/systemd/system/$X11_UNIT" "$CONFIG"; do
    [ -f "$f" ] && cp -a "$f" "$BACKUP_DIR/"
  done
  echo "[DSH] 旧配置/服务单元已备份到 $BACKUP_DIR"
fi

echo "[DSH] 停止旧 Bridge 服务 ..."
systemctl stop "$BRIDGE_UNIT" 2>/dev/null || true

echo "[DSH] 安装 Bridge 文件到 $INSTALL_DIR ..."
install -d -m 755 "$INSTALL_DIR"
install -d -m 750 "$CONFIG_DIR"
chown "root:$SVC_GROUP" "$CONFIG_DIR"
chmod 750 "$CONFIG_DIR"
install -m 755 "$SCRIPT_DIR/linux-bridge.mjs" "$INSTALL_DIR/linux-bridge.mjs"
install -m 755 "$SCRIPT_DIR/x11-helper.mjs" "$INSTALL_DIR/x11-helper.mjs"
install -m 755 "$SCRIPT_DIR/start-x11.sh" "$INSTALL_DIR/start-x11.sh"
if [ -f "$SCRIPT_DIR/bridge.example.json" ]; then install -m 644 "$SCRIPT_DIR/bridge.example.json" "$INSTALL_DIR/bridge.example.json"; fi

echo "[DSH] 写入设备配置（$CONFIG，权限 600）..."
DSH_CFG_GATEWAY="$GATEWAY" DSH_CFG_DEVICE="$DEVICE" DSH_CFG_TOKEN="$TOKEN" \
DSH_CFG_HELPER="$INSTALL_DIR/x11-helper.mjs" DSH_CFG_DISPLAY="$DISPLAY_NUM" DSH_CFG_XAUTH="$XAUTHORITY_PATH" \
DSH_CFG_PATH="$CONFIG" "$NODE_BIN" - <<'NODE'
const fs = require('fs');
const env = process.env;
const c = {
  gateway: env.DSH_CFG_GATEWAY,
  device: env.DSH_CFG_DEVICE,
  token: env.DSH_CFG_TOKEN,
  helper: env.DSH_CFG_HELPER,
  display: env.DSH_CFG_DISPLAY,
};
if (env.DSH_CFG_XAUTH) c.xauthority = env.DSH_CFG_XAUTH;
fs.writeFileSync(env.DSH_CFG_PATH, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(env.DSH_CFG_PATH, 0o600);
NODE
chown "$SERVICE_USER:$SVC_GROUP" "$CONFIG"
chmod 600 "$CONFIG"
unset TOKEN

AFTER="network-online.target"
WANTS="network-online.target"
if [ "$WITH_XVFB" = "1" ]; then
  AFTER="$AFTER $X11_UNIT"
  WANTS="$WANTS $X11_UNIT"
  echo "[DSH] 写入虚拟 X11 桌面服务 $X11_UNIT ..."
  cat > "/etc/systemd/system/$X11_UNIT" <<UNIT
[Unit]
Description=DSH Remote CUA virtual X11 desktop (Xvfb + openbox + xterm) $DISPLAY_NUM
After=network.target
Before=$BRIDGE_UNIT

[Service]
Type=simple
User=$SERVICE_USER
Group=$SVC_GROUP
Environment=HOME=$SVC_HOME
Environment=DISPLAY=$DISPLAY_NUM
ExecStart=$INSTALL_DIR/start-x11.sh $DISPLAY_NUM
Restart=always
RestartSec=2
KillMode=control-group
NoNewPrivileges=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT
else
  echo "[DSH] 使用已有 X11 显示 $DISPLAY_NUM（不启动虚拟桌面）..."
  systemctl disable --now "$X11_UNIT" 2>/dev/null || true
  rm -f "/etc/systemd/system/$X11_UNIT"
fi

echo "[DSH] 写入 Bridge 服务 $BRIDGE_UNIT ..."
cat > "/etc/systemd/system/$BRIDGE_UNIT" <<UNIT
[Unit]
Description=DSH Remote CUA Linux Bridge (${DEVICE})
After=$AFTER
Wants=$WANTS
StartLimitIntervalSec=0

[Service]
Type=simple
User=$SERVICE_USER
Group=$SVC_GROUP
WorkingDirectory=$INSTALL_DIR
Environment=DISPLAY=$DISPLAY_NUM
ExecStart=$NODE_BIN $INSTALL_DIR/linux-bridge.mjs --config $CONFIG
Restart=always
RestartSec=3
NoNewPrivileges=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
if [ "$WITH_XVFB" = "1" ]; then
  systemctl enable "$X11_UNIT" >/dev/null 2>&1 || true
  systemctl restart "$X11_UNIT"
  sleep 2
fi
systemctl enable "$BRIDGE_UNIT" >/dev/null 2>&1 || true
systemctl restart "$BRIDGE_UNIT"
sleep 3

OK=1
if [ "$WITH_XVFB" = "1" ] && ! systemctl is-active --quiet "$X11_UNIT"; then
  echo "[失败] 虚拟 X11 服务未运行，最近日志：" >&2
  journalctl -u "$X11_UNIT" -n 25 --no-pager >&2 || true
  OK=0
fi
if ! systemctl is-active --quiet "$BRIDGE_UNIT"; then
  echo "[失败] Bridge 服务未运行，最近日志：" >&2
  journalctl -u "$BRIDGE_UNIT" --since '2 minutes ago' -n 40 --no-pager >&2 || true
  OK=0
fi
[ "$OK" = "1" ] || exit 1

echo ""
echo "============================================================"
echo " DSH Remote CUA Bridge 安装完成"
echo " 设备 ID     : $DEVICE"
echo " 运行用户    : $SERVICE_USER"
echo " 配置文件    : $CONFIG"
echo " 安装目录    : $INSTALL_DIR"
if [ "$WITH_XVFB" = "1" ]; then
  echo " 显示模式    : 虚拟 X11 桌面 $DISPLAY_NUM（$X11_UNIT）"
else
  echo " 显示模式    : 既有 X11 显示 $DISPLAY_NUM"
fi
echo " Bridge 服务 : $BRIDGE_UNIT (enabled)"
echo "------------------------------------------------------------"
echo " 查看状态：sudo systemctl status $BRIDGE_UNIT --no-pager"
echo " 查看日志：sudo journalctl -u $BRIDGE_UNIT -n 30 --no-pager"
echo " 重启服务：sudo systemctl restart $BRIDGE_UNIT"
echo "------------------------------------------------------------"
journalctl -u "$BRIDGE_UNIT" -n 12 --no-pager 2>/dev/null | grep -E 'connected to gateway|listening|error|Error|ECONN|401|403' | tail -5 || true
echo "请到控制台 → 受控设备 确认设备上线。"
if [ "$WITH_XVFB" = "1" ]; then
  echo "提醒：当前为虚拟 X11 桌面，只能看到该 X11 会话内的应用（默认 xterm）；无法看到 Wayland/GNOME 桌面。"
fi
echo "============================================================"
exit 0
