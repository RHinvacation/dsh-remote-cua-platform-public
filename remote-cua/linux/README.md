# DSH Remote CUA — Linux X11 Green Bridge

轻量、仅出站的私人 Linux X11 桌面桥接组件：云端 DSH 通过官方 CUA 工具运行时操作本机，模型 Key 与请求只在云端，Linux 端不安装 DSH、不保存模型 Key、不开放入站端口。

## 前置条件

- Linux 桌面运行在 **X11** 会话（`echo $XDG_SESSION_TYPE` → `x11`；Wayland 原生会话尚未支持）。
- Node.js **22+**（使用内置 `WebSocket` 的 node），`xdotool`、`xprop`、`xwininfo`、`ffmpeg`（x11grab）在 PATH 中。
- 云端管理员已用 `dsh-remote-cua-admin add <device> <owner-email> <linux-user>` 生成设备 ID 与一次性 pairing token，并已安装 `@dxw/dsh-cua-linux` provider、用 `dsh-remote-cua-switch linux` 切换（或按你的部署方式配置）。

## 安装（普通用户，无需 root）

```bash
tar -xzf dsh-cua-linux-x11-bridge-1.0.0.tar.gz
cd dsh-cua-linux-x11-bridge
cp bridge.example.json bridge.json   # edit gateway/device/token/xauthority
bash install-linux-bridge.sh --config ./bridge.json --display :0 --xauthority "$HOME/.Xauthority"
```

安装脚本会：

- 复制 `linux-bridge.mjs`、`x11-helper.mjs` 到 `~/.local/share/dsh-cua-linux/`；
- 把配置写入 `~/.config/dsh-cua-linux/bridge.json`（0600），并自动把 `helper` 指向安装目录；
- 创建并启用 systemd user 服务 `dsh-cua-linux-bridge.service`（`WantedBy=default.target graphical-session.target`、`PartOf=graphical-session.target`、`Restart=always`），注销/重新登录 X11 桌面后会自动重新拉起（已在 deepin 25 注销重登实测）；
- 若只需手动运行，可加 `--no-systemd`，按脚本输出的命令启动。

查看状态与日志：

```bash
systemctl --user status dsh-cua-linux-bridge
journalctl --user -u dsh-cua-linux-bridge -f
```

若 SSH 会话中看不到 user bus：`export XDG_RUNTIME_DIR=/run/user/$(id -u)`。

> 配对 token 只应保存在本机 `bridge.json`（0600）。云端删除/撤销设备：`dsh-remote-cua-admin revoke <device>`，网关会立即丢弃该设备的连接与任务；恢复需重新配对/启用并重启网关，Bridge 会自动重连。

## 卸载

```bash
systemctl --user disable --now dsh-cua-linux-bridge
rm -f ~/.config/systemd/user/dsh-cua-linux-bridge.service ~/.config/dsh-cua-linux/bridge.json
rm -rf ~/.local/share/dsh-cua-linux
systemctl --user daemon-reload
```

## 能力与已验证范围

- 云端能力：`cua_run_code` 官方的 `getCapabilities/listApps/findApps/getApp/launchApp/listWindows/getState/screenshot` 及输入 `mouseMove/toggleMouse/click/typeText/paste/pressKey/sendKeyEvent/scroll/drag`；`getApp`、应用启动及系统键鼠仍走 DSH 云端应用授权/系统输入审批。
- 应用发现与启动：`listApps` 同时返回运行中的 X11 窗口应用和已安装的 `.desktop` 应用（`isRunning:false`，如 `desktop:dde-file-manager`）；对未运行应用调用 `getApp` 并获批后，会通过 `gio launch`（或回退为解析 Exec 的 detached spawn）启动，等待匹配的 X11 窗口出现后返回同一 appHandle。
- 已在 **Deepin 25 / X11 / kwin_x11 / 1280×800** 实机验证只读、截图与终端点击/键盘/粘贴/滚轮等输入、`launchApp` 启动文件管理器/归档管理器/系统监视器，以及设备撤销、服务自动重启与自动重连。
- 已知边界：
  - 无原生无障碍语义树（`getState` 返回窗口清单与几何说明），不支持 `listActions/getActionSchema/invoke/performAction/setValue/selectText`；
  - `launchApp` 依据 `.desktop` 的 Exec 启动并轮询匹配 X11 窗口（最多约 10 秒）；仅支持有可见 X11 窗口的应用，`Terminal=true` 或纯后台服务/托盘应用不在列表内，启动慢于轮询上限的应用会超时；
  - 截图通过 ffmpeg x11grab 抓窗口所在根窗口区域，若有其他置顶窗口覆盖，会出现在截图里；无窗口像素直接抓取；
  - `permissionStatus` 返回 Windows 兼容形状以使官方 CUA 设置页加载（`getCapabilities().platform` 仍为 `linux`）；Linux 无等价系统权限 UI；
  - `gcr-prompter` 等全局键盘 grab 弹窗会抢占 `xdotool` 注入的键盘事件；测试/使用前需关闭这些弹窗；
  - 其他发行版尚未做真实桌面实机验证；已在 Ubuntu 24.04.5 LTS 容器 + Xvfb/openbox/xterm 下直接交叉回归 helper：应用发现、listWindows/getState、ffmpeg 截图、click/typeText/pressKey 均通过（见上级 README 7.8）；该测试未运行完整 Bridge/gateway/systemd。
  - Wayland 原生会话不支持/未验证；在 deepin 25 VMware 测试机上尝试切入 Treeland Wayland 会话时，dde-session 未成功拉起合成器/wayland socket（子进程处于 defunct），因此未完成原生 Wayland 功能验证；X11 会话已恢复并通过重登回归。按当前架构预期 Wayland 下仅可能操作 XWayland 窗口，不能承诺原生 Wayland 控制。
- 详细研发记录、证据与架构见上级 [remote-cua/README.md](../README.md)。
