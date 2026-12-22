# DSH Remote CUA Platform

一个面向多用户的 **DeepSeek Harness（DSH）访问与远程电脑操作平台**。项目将账号、访问授权、独立 DSH 实例、模型 API Key、远程 CUA（Computer Use Agent）设备与导航门户整合在一起，提供管理后台和个人控制台两套 Web 界面。

## 功能特性

- **多用户与访问授权**：邮箱验证码登录、管理员审批、访问等级 / 有效期 / 次数控制、操作审计与登录设备管理。
- **隔离的 DSH 实例**：每个用户拥有独立运行环境；支持空闲回收、访问时自动拉起、独立 API Key 加密保存与系统主 Key 生命周期管理。
- **插件与自动化治理**：对插件安装、连接器配置与自动化任务提供「自主管理 / 白名单 / 只读锁定」三档策略。
- **远程 CUA**：通过出站 WebSocket 将 Windows / Linux X11 受控端接入云端，支持设备配对、遥测、使用记录与自助设备管理。
- **管理后台**：系统用户、访问与治理、系统主 Key、控制台配置、操作日志、资源调度、服务监控与服务器日志。
- **个人控制台**：概览、我的权限、API Key、我的实例、受控设备、活动记录、账号安全与使用指引，并内置面向新用户的新手教程与版本更新速览。
- **DeepSeek 开源项目导航**：内置一个纯静态导航页，收录 DeepSeek 官方 47 个开源仓库，分为 6 个类别，支持搜索和浅色 / 深色主题。

## 仓库结构

| 路径 | 说明 |
| --- | --- |
| `admin-ui/` | 管理后台（React + Vite） |
| `console-ui/` | 个人控制台（React + Vite，含新手教程与版本更新速览） |
| `portal/` | DeepSeek 开源项目导航静态页及图标 |
| `server/auth/` | 站点后端 `server.js`（Node.js + PostgreSQL） |
| `server/extras/` | DSH Web 注入扩展（用量、授权弹窗、系统主 Key 等） |
| `server/scripts/` | 实例开通、启动、Key 生命周期、OTP、远程 CUA 管理与治理脚本 |
| `server/systemd/`、`server/nginx/` | 云端 systemd 与 nginx 配置示例 |
| `server/dsh-overrides/` | DSH Web 客户端的部署定制补丁 |
| `dsh-governance/` | 插件 / 连接器 / 自动化治理模块 |
| `dsh-models-plugin/` | 只读模型设置插件 `@dxw/dsh-models-settings` |
| `remote-cua/bridge/` | Windows Bridge 的 Go 源码 |
| `remote-cua/linux/` | Linux X11 Bridge、x11-helper、安装脚本与测试脚本 |
| `remote-cua/provider/` | 云端远程 CUA provider 适配包 |
| `remote-cua/gateway/` | 设备网关 `server.cjs` |
| `deploy/` | Windows / Linux 受控端部署脚本、Windows 安装程序源码与说明 |
| `docs/` | 架构与部署说明 |

## 快速开始

### 构建前端

```bash
cd admin-ui && npm install && npm run build
cd ../console-ui && npm install && npm run build
```

构建产物为各目录下的 `dist/`，可部署到 nginx 对应的静态目录。

### 部署导航门户

`portal/` 是纯静态单页，直接将其部署到任意静态站点即可；运行时不需要后端接口或额外脚本。条目均指向 DeepSeek 官方 GitHub 仓库。

### Linux X11 受控端

前置条件：X11 会话、Node.js 22+、`xdotool`、`xprop`、`xwininfo`、`ffmpeg`。

```bash
cd remote-cua/linux
cp bridge.example.json bridge.json    # 填写 gateway、device、token
bash install-linux-bridge.sh --config ./bridge.json --display "$DISPLAY" --xauthority "$XAUTHORITY"
```

也可以参考 `deploy/linux/install-linux-server.sh`，在无桌面的 Linux Server 上同时部署 Xvfb + openbox + xterm 虚拟 X11 桌面与 Bridge。

> Bridge 当前仅支持 X11；Wayland 原生会话不在远程画面与控制范围内。

### Windows 受控端

Windows Bridge 源码位于 `remote-cua/bridge/`。构建前需要从官方 DeepSeek Harness 分发包获取 `dsh-cua-windows` helper 文件，放入 `remote-cua/bridge/payload/win-x64/`，然后执行：

```powershell
cd remote-cua\bridge
go build -trimpath -ldflags "-s -w" -o ..\dist\win-x64\dsh-cua-bridge.exe .
```

`deploy/windows/` 提供图形安装程序源码和无界面 PowerShell 安装脚本。helper 文件的使用与分发请遵循官方随附许可；详见 [deploy/README.md](deploy/README.md)。

## 云端部署

云端平台由 Node.js 服务（`server/auth`）、PostgreSQL、nginx、systemd 与 DeepSeek Harness 运行时组成，目前面向 Linux 服务器部署。详细组件映射与部署步骤见 [docs/deployment.md](docs/deployment.md)。

- 部署前请按实际环境调整域名、路径、用户名与证书；
- `bridge.example.json`、`server/nginx/` 等配置文件中的域名、邮箱均为示例占位符；
- 请自行生成并妥善保管 `bridge.json`、`secret.key`、`db.json`、`smtp.json` 等运行时配置，不要提交到版本库。

## 远程 CUA 说明

- 终端 Bridge 只保存设备配对 token，仅主动出站连接网关，不需要开放入站端口；
- 模型请求和模型 Key 只保留在云端；
- Windows Bridge 需要运行在已登录且解锁的交互式桌面会话中；
- 设备 token 泄露或设备丢失时，可在控制台重新配对或撤销。
- 远程 CUA provider 内置运行时 Claude/Anthropic 排除守卫（`remote-cua/provider/dsh-cua-remote/lib/claude-exclusion.js`）：本插件仅面向 DeepSeek Harness，不支持、不授权通过 Claude 模型或 Claude Code 驱动；配置校验、环境变量/MCP clientInfo 检测、审计日志、默认开启及显式自测关闭项见插件仓库 README「Claude / Anthropic 排除与运行时守卫」。

## 许可与声明

- 本仓库自研代码（包括本项目原创的远程适配 provider 与 Windows Bridge）：MITNC-1.0（source-available，非 OSI 认证开源许可证），见 [LICENSE](LICENSE)。SPDX：`LicenseRef-MITNC-1.0`。
- v1.0.1 及更早版本按分发时的 MIT 条款继续有效（不追溯、不回填）；自换证 commit `5745ffdc7d91636fddeebd766ea6eaafb4d2d49b`（2026-12-22，`docs: adopt MIT + NO CLAUDE License (MITNC-1.0)`）起，主分支源码适用 MITNC-1.0；下一发布版（拟 v1.1.0）将是首个 MITNC 版本。
- 上游 DeepSeek Harness 组件、源自上游的修改副本及第三方依赖按其各自上游许可授权（MIT / BSD-3-Clause 等），不在 MITNC 覆盖范围内；逐文件归属详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 机器可读 TDM 选择退出（不用于 AI 训练/抓取）：nginx 响应头 `X-Robots-Tag: noai, noimageai`、页面 `<meta name="robots" content="noai, noimageai">`、每个域名根目录各自的 `robots.txt`；该技术措施不改变上述许可边界。
- **`robots.txt` 只是约定，`User-Agent` 可被伪造，不能替代服务端拦截**：站点在 nginx 侧用 `server/nginx/claude-block.conf` 的 `map $http_user_agent $block_claude` 识别 `claudebot|claude-web|claude-user|claude-searchbot|anthropic-ai|claude-code`，在两个 HTTPS vhost 的 `location /` 内返回 403，并仅由 nginx 默认 access log 记录（不返回投毒或破坏性响应）；`location = /robots.txt` 单独放行以让守规矩的爬虫读取规则。部署方式与 curl 自测见 [docs/deployment.md](docs/deployment.md)。
- DeepSeek 名称与图标为其权利人资产，本项目与 DeepSeek 官方无隶属或背书关系。

## 版本与发布

- 当前版本：**v1.0.1**（2026-12-17），远程 CUA 适配升级到官方 DSH `0.3.0-rc.3`；
- v1.0.1 是最后一个 MIT 版本；下一发布版（拟 **v1.1.0**）将是首个 MITNC-1.0 版本；
- Release：https://github.com/RHinvacation/dsh-remote-cua-platform-public/releases/tag/v1.0.1
- 独立移植版 CUA 插件仓库：https://github.com/RHinvacation/dsh-remote-cua
- 变更记录：见 [CHANGELOG.md](CHANGELOG.md)。

## 许可与依赖门禁

本地从仓库根目录运行：

```bash
node scripts/check-license-guard.mjs
```

`.github/workflows/license-guard.yml` 在 `pull_request`（以及 `main` push）阶段运行同一脚本，拦截：新增依赖/锁文件中的 `@anthropic-ai/*` 等 Anthropic/Claude 包、任何非锁文件中声明为 MIT 的 `license` 字段、private 包新增 `license` 字段、以及缺失或错误的 SPDX 头（自研文件须为 `LicenseRef-MITNC-1.0`，上游派生文件须保留上游 `MIT`/`BSD-3-Clause`）。失败信息包含具体文件与原因。
