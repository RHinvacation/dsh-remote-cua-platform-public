# 部署概览（Public Edition）

本项目由三部分组成：Web 静态站点、Linux 云端多用户服务与远程 CUA 受控端。下面的路径均为通用示例，请按实际环境替换域名、用户名、端口和证书。

## 1. 组件与目录

| 组件 | 源码 | 典型位置 |
| --- | --- | --- |
| 管理后台 | `admin-ui/` | `/var/www/admin/`（`npm run build` 产物） |
| 个人控制台 | `console-ui/` | `/var/www/home/dashboard/`（`npm run build` 产物） |
| 导航门户 | `portal/` | `/var/www/portal/`（纯静态，仅依赖自身图标与 favicon） |
| 站点后端 | `server/auth/server.js` | `/opt/dsh-auth/`（`dsh-auth` systemd 服务） |
| DSH Web 注入扩展 | `server/extras/` | 由 nginx `sub_filter` 注入 |
| 实例与 Key 脚本 | `server/scripts/` | `/usr/local/bin/` |
| systemd / nginx 模板 | `server/systemd/`、`server/nginx/` | `/etc/systemd/system/`、`/etc/nginx/` |
| 远程 CUA 网关 | `remote-cua/gateway/server.cjs` | `/opt/dsh-remote-cua/gateway/` |
| 远程 CUA provider | `remote-cua/provider/` | DSH profile / `/opt/dsh-remote-cua/` |
| 受控端 | `remote-cua/bridge/`、`remote-cua/linux/` | Windows / Linux 受控电脑（Bridge） |

## 2. Linux 云端平台（概要）

1. 准备 Node.js 22+、PostgreSQL、nginx、systemd；
2. 安装后端依赖 `cd server/auth && npm ci --omit=dev`，生成运行时配置（`db.json`、`pgpass.txt`、`smtp.json`、`secret.key`），权限 600，**不要提交到仓库**；
3. 按环境调整 `server/scripts/` 与 `server/systemd/` 中的用户名、路径与端口，安装 systemd 服务；
4. 按 `dsh-governance/README.md` 将补丁文件应用到对应 DSH 包（保留上游许可与备份），配置模型设置插件；
5. 调整 `server/nginx/` 配置并配置 HTTPS，构建并部署 `admin-ui`、`console-ui`、`portal`；
6. 部署远程 CUA 网关、provider 与受控端 Bridge。

> 需要已安装的 DeepSeek Harness 及其官方 CUA 组件；本仓库不包含官方运行时与 helper 二进制。

## 3. 受控端：Windows / Linux

- **Windows**：源码见 `remote-cua/bridge/`（Go）。构建前需要从官方 DSH 分发提取 Windows helper 到 `remote-cua/bridge/payload/win-x64/`。`deploy/windows/` 提供图形安装程序源码与 PowerShell 部署脚本；官方 helper 二进制不随公开仓库分发，请自行构建并遵守随附许可。
- **Linux X11**：`remote-cua/linux/install-linux-bridge.sh` 安装到用户目录并创建 user systemd 服务；仅支持 X11，Wayland 原生会话不在支持范围。无头服务器可用 `deploy/linux/install-linux-server.sh` 一并部署 Xvfb/openbox/xterm 虚拟桌面。

## 4. 验证思路

```bash
systemctl is-active nginx dsh-auth dsh-web
curl -fsS http://127.0.0.1:9444/health
# Linux Bridge
systemctl --user status dsh-cua-linux-bridge --no-pager
```

控制台「受控设备」显示设备上线即表示 Bridge → 网关 → 云端链路打通。
