# DSH Remote CUA Platform · Public Edition

> 开源脱敏版：DSH 多用户访问与远程 CUA 平台。把一台云服务器上的 DeepSeek Harness（DSH）做成可自助注册、审批、授权、隔离实例，并能通过受控端 Bridge 远程操作 Windows / Linux X11 电脑的完整平台。
>
> 公开仓库：https://github.com/RHinvacation/dsh-remote-cua-platform-public

## 与私有完整版的区别

- 本仓库是可公开的开源脱敏版，**不包含**真实服务器配置、token、密码、私钥、数据库数据、运行日志、私有运维手册或内部发布凭据；
- 导航门户只保留 **DeepSeek 官方开源项目（47 个，6 个分类，可搜索）** 与站点必需的主题、搜索、favicon 等基础资源，不包含其他厂商、个人站点或第三方品牌图标；
- Windows 官方 helper 二进制不随本仓库分发；如自行构建 Windows Bridge / 安装程序，请从官方 DSH 分发包获取 helper 并遵守其随附许可。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `admin-ui/` | 管理后台 React + Vite 源码 |
| `console-ui/` | 个人控制台 React + Vite 源码（含新手教程与版本化新功能速览） |
| `portal/` | DeepSeek 官方开源项目导航（静态单页，仅 DeepSeek 项目） |
| `server/auth/`、`server/extras/`、`server/scripts/`、`server/systemd/`、`server/nginx/` | 账号/授权/实例/API Key/设备管理后端、DSH Web 注入扩展、部署脚本与配置模板（占位域名） |
| `dsh-governance/` | 插件 / 连接器 / 自动化治理的上游模块补丁 |
| `dsh-models-plugin/` | 只读模型设置插件 `@dxw/dsh-models-settings` |
| `remote-cua/bridge/` | Windows Bridge Go 源码 |
| `remote-cua/linux/` | Linux X11 Bridge、x11-helper、安装脚本与测试脚本 |
| `remote-cua/provider/`、`remote-cua/gateway/` | 云端远程 CUA provider 与设备网关 |
| `deploy/` | Windows / Linux 部署脚本与说明 |
| `docs/` | 通用部署文档 |

## 能力概览

- 邮箱验证码登录、管理员审批、访问授权（等级 / 有效期 / 次数）、审计与登录设备管理；
- 每用户独立 DSH 实例、个人 API Key 加密保存与系统主 Key 生命周期；
- 插件、连接器、自动化三档治理（自主管理 / 白名单 / 只读锁定）；
- 远程 CUA 设备网关、Windows 绿色 Bridge（Go）、Linux X11 Bridge、设备遥测与自助配对/撤销；
- React 管理后台与个人控制台；新人教程与版本更新速览；
- DeepSeek 官方开源项目分类导航。

## 快速开始

```bash
# 前端构建
cd admin-ui && npm install && npm run build
cd ../console-ui && npm install && npm run build

# 导航站：静态部署 portal/ 即可（只依赖自身资源，无后端请求）
```

Linux X11 受控端使用 `remote-cua/linux/install-linux-bridge.sh`；云端部署参考 `docs/deployment.md` 与各服务目录中的说明。

> 云端多用户后端当前面向 Linux（systemd + nginx + PostgreSQL）；Windows 端作为受控端 Bridge。

## 安全与配置

- 仓库中所有域名、IP、邮箱均为占位符（如 `your-domain.example`、`admin@example.com`）；
- 不要提交 `bridge.json`、`secret.key`、`db.json`、`pgpass.txt`、`smtp.json`、`.env` 等运行时配置；
- 配对 token 泄露后应立即在控制台重新配对，并更新受控端配置。

## 许可

- 本仓库自研代码采用 [MIT License](LICENSE)。
- 上游 DeepSeek Harness 及官方子包、前端依赖等第三方组件的许可与声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- DeepSeek 名称与图标为其权利人商标/品牌资产，本项目与 DeepSeek 官方无隶属或背书关系。
