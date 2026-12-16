# DSH Remote CUA Bridge · Windows 安装程序

`DSHRemoteCUA-Setup-<版本>.exe` 是原生 Go + Win32 图形安装程序（无外部运行时依赖），内嵌 gzip 压缩后的 `dsh-cua-bridge.exe`。

## 构建与使用

> Windows Bridge 需要 DeepSeek Harness 官方 helper 运行时。请先按下文说明准备 helper 并构建安装程序；如分发构建产物，请随附其许可证与第三方声明。

1. 构建得到 `DSHRemoteCUA-Setup-1.0.0.exe`；
2. 右键「以管理员身份运行」（双击时若非管理员会自动请求 UAC）；
3. 填写控制台「受控设备」生成的网关地址、设备 ID、配对 Token；
4. 点击「开始安装」，成功后点击退出；
5. 再次运行可点击「卸载已安装版本」。

安装位置：`C:\ProgramData\DSH-CUA\`（`dsh-cua-bridge.exe`、`bridge.json`、`bridge.example.json`、`start-bridge.cmd`）。
登录自启：`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 下的 `DSH Remote CUA Bridge`。

## 静默安装 / 卸载

```powershell
Start-Process -FilePath .\DSHRemoteCUA-Setup-1.0.0.exe -Wait -ArgumentList @(
  '--silent',
  '--gateway','wss://your-domain.example/device-gw',
  '--device','win-server-01',
  '--token','<pairing-token>'
)

# 卸载
Start-Process -FilePath .\DSHRemoteCUA-Setup-1.0.0.exe -Wait -ArgumentList @(
  '--silent','--uninstall'
)
```

参数：`--silent`、`--gateway`、`--device`、`--token`、`--no-autostart`、`--no-start`、`--install-dir`、`--uninstall`（也支持 `--gateway=...` 形式，以及环境变量 `DSH_GATEWAY` / `DSH_DEVICE` / `DSH_TOKEN`）。

默认安装到 ProgramData 需要管理员权限；若通过 `--install-dir` 指定当前用户可写的测试目录，可不提权运行（便于自动化测试；不要在生产环境把服务装到用户目录）。

## 从源码构建

依赖 Go 1.21+、PowerShell 7、已构建好的 `dsh-cua-bridge.exe`（可由 `remote-cua/bridge/` 用 `go build` 生成）。

```powershell
pwsh -File .\build.ps1 -BridgeExe ..\..\..\remote-cua\dist\win-x64\dsh-cua-bridge.exe -Version 1.0.0
```

`build.ps1` 会：
1. gzip 压缩 `dsh-cua-bridge.exe` 到 `payload/dsh-cua-bridge.exe.gz`；
2. `go build` 生成 `dist/DSHRemoteCUA-Setup-<版本>.exe`。

> `payload/` 与 `dist/` 已在 `.gitignore` 中排除；官方 Bridge 二进制通过 Release 或本地构建提供。

## 实现要点

- 单文件原生 Win32 GUI：Win32 API 直接创建窗口与控件，无 PowerShell/WinForms/.NET/WebView 依赖；
- 安装时按 **exe 完整路径** 匹配并停止旧 Bridge，避免误杀其他目录的实例；
- 配置写入后调用 `icacls` 仅授权当前用户、SYSTEM、Administrators；
- 登录自启使用当前用户 `HKCU ...\Run`；
- 支持自定义安装目录、静默模式、卸载；
- 要求保持已登录且解锁的交互式桌面会话（Session 0 服务方式无法采集用户桌面）。
