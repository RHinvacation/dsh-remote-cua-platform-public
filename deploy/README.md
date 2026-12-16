# 部署与构建（Public Edition）

本目录提供远程 CUA 受控端 Bridge 的部署脚本。公开仓库只分发自研源码/脚本；官方 Windows helper 二进制不随本仓库分发，需要从官方 DSH 分发自行获取并遵守其许可。

## 1. Linux Server 一键部署

前置：Linux（支持 systemd）、`curl`、`sudo`；支持 X11 或自动部署 Xvfb/openbox/xterm 虚拟桌面。脚本会安装缺失依赖（Node.js 22+、xdotool、xprop、xwininfo、ffmpeg 等）。

```bash
export DSH_GATEWAY='wss://your-domain.example/device-gw'
export DSH_DEVICE='linux-server-01'
export DSH_TOKEN='<控制台生成的一次性配对token>'
curl -fsSL 'https://api.github.com/repos/RHinvacation/dsh-remote-cua-platform-public/contents/deploy/bootstrap-linux.sh?ref=v1.0.0' \
  -H 'Accept: application/vnd.github.raw' | bash
```

可选参数写在 `| bash -s --` 后：`--display :98`、`--no-xvfb --display :0 --xauthority <file>`、`--user <name>`、`--skip-deps`。

安装后：

```bash
sudo systemctl status dsh-cua-linux-bridge --no-pager
sudo journalctl -u dsh-cua-linux-bridge -n 30 --no-pager
sudo systemctl restart dsh-cua-linux-bridge
```

仅支持 X11；Ubuntu 26.04 默认 GNOME Wayland 桌面无法被截取/控制，默认虚拟桌面只显示 X11 会话内的 xterm。

## 2. Windows 受控端

公开仓库不包含官方 `dsh-cua-windows` helper 二进制，因此不直接提供预构建的 Bridge/安装程序。需要自行从官方 DSH 分发包取得 helper 后构建：

```powershell
cd remote-cua\bridge
# 将官方 helper 文件（dsh-cua-windows.exe 及同目录 DLL 等）放入 payload\win-x64\
go build -trimpath -ldflags "-s -w" -o ..\dist\win-x64\dsh-cua-bridge.exe .
```

构建完成后可使用：

- `deploy/windows/install-windows.ps1`：PowerShell 安装（复制 Bridge、写配置、ACL、登录自启）；
- `deploy/windows/installer/`：原生 Win32 图形安装程序源码，`build.ps1 -BridgeExe <dsh-cua-bridge.exe路径>` 生成 `DSHRemoteCUA-Setup-1.0.0.exe`。

```powershell
.\install-windows.ps1 -Gateway 'wss://your-domain.example/device-gw' -Device 'win-server-01' -Token '<配对token>'
```

安装程序/脚本需以管理员身份运行；Bridge 必须运行在已登录且解锁的交互式桌面会话中。分发包含官方 helper 的二进制前，请自行汇总并随附其 MIT / BSD-3-Clause 及内嵌 .NET 组件的许可声明。

## 3. Linux Bridge 源码安装（桌面用户模式）

```bash
cd remote-cua/linux
cp bridge.example.json bridge.json   # 修改 gateway / device / token
bash install-linux-bridge.sh --config ./bridge.json --display "$DISPLAY" --xauthority "$XAUTHORITY"
```

## 4. 许可

自研脚本与代码采用根目录 [MIT License](../LICENSE)。DeepSeek Harness 及官方子包、第三方组件许可见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
