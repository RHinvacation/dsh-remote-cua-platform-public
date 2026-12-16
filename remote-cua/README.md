# Remote CUA

远程 Computer Use Agent 组件：让云端的 DeepSeek Harness 通过出站 WebSocket 连接受控端 Bridge，再经官方 CUA helper 操作 Windows，或经 Linux X11 helper 操作 X11 桌面。

## 目录

- `bridge/`：Windows 绿色 Bridge（Go）。将官方 helper 放入 `payload/win-x64/` 后 `go build -trimpath -ldflags "-s -w" -o dsh-cua-bridge.exe .`。构建所需的官方 helper 可从 DeepSeek Harness 分发包获取，其使用与再分发请遵守官方随附许可。
- `linux/`：Linux X11 Bridge、`x11-helper.mjs`、安装与测试脚本。Node.js 22+，依赖 `xdotool`、`xprop`、`xwininfo`、`ffmpeg`；仅支持 X11。
- `provider/`：云端 DSH provider 适配包 `dsh-cua-remote`（Windows helper 远程适配）与 `dsh-cua-linux`。
- `gateway/`：设备网关 `server.cjs`，仅监听回环，nginx 暴露 `/device-gw`（WSS）。

## 安全模型

- 模型 Key 与模型请求只在云端；受控端 Bridge 只保存设备配对 token，仅主动出站，不开放入站端口；
- 云端设备登记只保存 token 的 SHA-256；泄露的 token 应立即在控制台重新配对；
- Windows Bridge 必须运行在已登录且解锁的交互式桌面会话中，不能作为 Session 0 服务运行；
- Linux Bridge 仅支持 X11；Wayland 原生会话不支持。

## 上游许可

远程 CUA provider 适配自 DeepSeek 官方组件，相关文件保留上游 MIT / BSD-3-Clause 条款；详见根目录 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
