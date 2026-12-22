#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# DSH Remote CUA Platform - Linux Server 受控端一键部署引导
# 通过一键命令以 curl ... | bash 执行（以当前用户下载，再用 sudo 调用安装脚本）；
# 下载 GitHub Release 中的 Linux 发布包并调用安装脚本。
# 环境变量：
#   DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN  必填：云端网关、设备 ID、配对 token
#   GITHUB_TOKEN                          可选：访问镜像或私有仓库时需要 Contents:Read 权限的 PAT
#   DSH_VERSION                           可选：发布版本，默认 1.0.1
# 其余参数（如 --display :98 / --no-xvfb / --skip-deps）会原样传给 install-linux-server.sh。
set -euo pipefail

REPO="RHinvacation/dsh-remote-cua-platform-public"
VERSION="${DSH_VERSION:-1.0.1}"
VERSION="${VERSION#v}"
TAG="v$VERSION"
GATEWAY="${DSH_GATEWAY:-}"
DEVICE="${DSH_DEVICE:-}"
TOKEN="${DSH_TOKEN:-}"

fail() { echo "[失败] $*" >&2; exit 1; }

[ -n "$GATEWAY" ] && [ -n "$DEVICE" ] && [ -n "$TOKEN" ] || fail "缺少 DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN 环境变量（配对信息来自控制台 → 受控设备）。"
if [ "$(id -u)" -ne 0 ]; then command -v sudo >/dev/null 2>&1 || fail "需要 sudo 权限来安装系统服务。"; fi
command -v curl >/dev/null 2>&1 || fail "需要 curl。"
command -v tar >/dev/null 2>&1 || fail "需要 tar。"

TMP="$(mktemp -d /tmp/dsh-cua-release.XXXXXX)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

AUTH_ARGS=()
if [ -n "${GITHUB_TOKEN:-}" ]; then AUTH_ARGS=(-H "Authorization: Bearer $GITHUB_TOKEN"); fi

API_URL="https://api.github.com/repos/$REPO/releases/tags/$TAG"
echo "[DSH] 获取 $TAG 发布信息 ..."
if ! curl -fsSL --retry 2 -H 'User-Agent: dsh-deploy' -H 'Accept: application/vnd.github+json' "${AUTH_ARGS[@]}" "$API_URL" -o "$TMP/release.json"; then
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    fail "读取发布 $TAG 失败：请检查 GITHUB_TOKEN 是否有效并具有 Contents:Read 权限，以及 Release $TAG 是否已发布。"
  else
    fail "读取发布 $TAG 失败：仓库为 Private 时需要先 export GITHUB_TOKEN='<PAT>'（Contents:Read 权限）。"
  fi
fi

ASSET_NAME="$(grep -o '"name": *"[^"]*linux-x64[^"]*\.tar\.gz"' "$TMP/release.json" | head -1 | sed -E 's/.*"name": *"([^"]+)"/\1/')"
[ -n "$ASSET_NAME" ] || fail "发布 $TAG 中没有找到 Linux 发布包（*linux-x64*.tar.gz）。"
NAME_LINE="$(grep -n -F "\"name\": \"$ASSET_NAME\"" "$TMP/release.json" | head -1 | cut -d: -f1 || true)"
ASSET_URL="$(head -n "${NAME_LINE:-999999}" "$TMP/release.json" | grep '"url": "https://api.github.com/repos/.*/releases/assets/' | tail -1 | sed -E 's/.*"url": *"([^"]+)".*/\1/')"
[ -n "$ASSET_URL" ] || fail "无法解析发布附件下载地址。"

ARCHIVE="$TMP/$ASSET_NAME"
echo "[DSH] 下载 $ASSET_NAME ..."
if ! curl -fsSL --retry 2 -H 'User-Agent: dsh-deploy' -H 'Accept: application/octet-stream' "${AUTH_ARGS[@]}" "$ASSET_URL" -o "$ARCHIVE"; then
  fail "下载发布包失败（$ASSET_NAME）。请检查网络与 GITHUB_TOKEN 权限。"
fi
mkdir -p "$TMP/unpack"
tar -xzf "$ARCHIVE" -C "$TMP/unpack"
INSTALLER="$(find "$TMP/unpack" -type f -name 'install-linux-server.sh' | head -1)"
[ -n "$INSTALLER" ] || fail "发布包中未找到 install-linux-server.sh。"

if [ "$(id -u)" -eq 0 ]; then
  bash "$INSTALLER" --gateway "$GATEWAY" --device "$DEVICE" --token "$TOKEN" "$@"
else
  # 显式参数传给 sudo 下的安装脚本，避免 sudo 默认清空环境变量导致配对信息丢失
  sudo bash "$INSTALLER" --gateway "$GATEWAY" --device "$DEVICE" --token "$TOKEN" "$@"
fi
