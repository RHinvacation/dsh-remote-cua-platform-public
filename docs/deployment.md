# 部署概览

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

> 需要已安装的 DeepSeek Harness 及其官方 CUA 组件。

## 3. 受控端：Windows / Linux

- **Windows**：源码见 `remote-cua/bridge/`（Go）。构建前需要从官方 DSH 分发包获取 Windows helper 并放入 `remote-cua/bridge/payload/win-x64/`。`deploy/windows/` 提供图形安装程序源码与 PowerShell 部署脚本；helper 的使用与分发遵循官方随附许可。
- **Linux X11**：`remote-cua/linux/install-linux-bridge.sh` 安装到用户目录并创建 user systemd 服务；仅支持 X11，Wayland 原生会话不在支持范围。无头服务器可用 `deploy/linux/install-linux-server.sh` 一并部署 Xvfb/openbox/xterm 虚拟桌面。

## 4. 验证思路

```bash
systemctl is-active nginx dsh-auth dsh-web
curl -fsS http://127.0.0.1:9444/health
# Linux Bridge
systemctl --user status dsh-cua-linux-bridge --no-pager
```

控制台「受控设备」显示设备上线即表示 Bridge → 网关 → 云端链路打通。

## 5. Claude / Anthropic 排除与机器可读 TDM

- **nginx UA 拦截**：将 `server/nginx/claude-block.conf` 安装为 `/etc/nginx/snippets/claude-block.conf`。`server/nginx/dsh.conf` 顶部的 `include /etc/nginx/snippets/claude-block.conf;` 在 `http {}` 上下文声明 `map $http_user_agent $block_claude`（默认 0；匹配 `claudebot|claude-web|claude-user|claude-searchbot|anthropic-ai|claude-code`，大小写不敏感）。门户与 DSH 两个 HTTPS server 的 `location /` 内各有一行 `if ($block_claude) { return 403; }`；命中后只返回 403，并由 nginx 默认 access log 记录请求，不返回任何投毒、伪造或破坏性内容。`location = /robots.txt` 单独放行，使守规矩的爬虫仍能读到规则。
- **每个子域名各自根目录的 robots.txt**：
  - 门户域名：`portal/robots.txt` → `/var/www/portal/robots.txt`（也是 `/` 的静态根）；
  - DSH 子域名：`server/nginx/robots/dsh/robots.txt` → `/var/www/dsh-robots/robots.txt`（DSH vhost 的 `location = /robots.txt` 使用 `root /var/www/dsh-robots`）；
  - 子目录中的副本不会被爬虫视为站点根规则，因此必须部署到各子域名可访问的根路径 `/robots.txt`。
- **页面 meta 与响应头**：`admin-ui/index.html`、`console-ui/index.html`、`portal/index.html` 的 `<head>` 及 `server/auth/server.js` 的全部动态页面模板均含 `<meta name="robots" content="noai, noimageai">`；DSH 代理页面由 nginx `sub_filter '</head>' '<meta name="robots" content="noai, noimageai"></head>';` 注入同一 meta（响应头始终由 nginx 覆盖）。`server/nginx/sec-headers.conf` 与自带 `add_header Cache-Control` 的 location 均发送 `add_header X-Robots-Tag "noai, noimageai" always;`。
- **约定而非强制**：`robots.txt` 只是爬虫约定，`User-Agent` 可被伪造，不能替代服务端拦截；要真正拦截需启用上述 nginx/CDN 侧 UA 拦截并保留访问日志审计。该技术措施不改变许可边界，也不构成对任何使用的额外授权。
- **安装后自测**（域名替换为实际值）：

```bash
sudo nginx -t && sudo systemctl reload nginx
curl -sS -o /dev/null -w 'ClaudeBot portal / -> %{http_code}\n' -A 'ClaudeBot/1.0' https://your-domain.example/
# 期望 403（已识别爬虫，仅拒绝并记入 access log）
curl -sS -o /dev/null -w 'normal UA portal / -> %{http_code}\n' -A 'Mozilla/5.0 (X11; Linux x86_64)' https://your-domain.example/
# 期望 200（已登录）或 302（未登录跳转），绝不应是 403
curl -sS -o /dev/null -w 'ClaudeBot portal robots -> %{http_code}\n' -A 'ClaudeBot/1.0' https://your-domain.example/robots.txt
# 期望 200，正文包含 User-agent: ClaudeBot 与 Disallow: /
curl -sS -o /dev/null -w 'ClaudeBot dsh / -> %{http_code}\n' -A 'ClaudeBot/1.0' https://dsh.your-domain.example/
# 期望 403
curl -sS -D - -o /dev/null -A 'Mozilla/5.0' https://your-domain.example/ | grep -i '^x-robots-tag:'
# 期望 X-Robots-Tag: noai, noimageai
```

- **运行时守卫**：远程 CUA provider 的 `claude-exclusion.js` 与 CI 门禁见插件仓库 README；平台仓库本地门禁为 `node scripts/check-license-guard.mjs`。
