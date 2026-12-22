# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# DSH Remote CUA Bridge - Windows Server / Windows 10/11 一键部署脚本
# 兼容 Windows PowerShell 5.1 与 PowerShell 7。
# 用法（管理员 PowerShell）：
#   .\install-windows.ps1 -Gateway 'wss://your-domain.example/device-gw' -Device 'win-server-01' -Token '<pairing-token>'
# 也支持环境变量 DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN。
# 说明：Bridge 必须在已登录且解锁的交互式桌面会话中运行，才能截取和操作用户桌面；
#       Windows Server 请保持一个已登录的本地/远程桌面会话，不要使用“服务”方式运行到 Session 0。

[CmdletBinding()]
param(
  [string]$Gateway = $env:DSH_GATEWAY,
  [string]$Device = $env:DSH_DEVICE,
  [string]$Token = $env:DSH_TOKEN,
  [string]$InstallDir = '',
  [switch]$NoAutostart,
  [switch]$NoStart,
  # 仅测试使用：覆盖当前用户“启动”文件夹路径，正式部署不要传
  [string]$StartupDir = ''
)

$ErrorActionPreference = 'Stop'

function Fail([string]$Message) {
  Write-Host ''
  Write-Host "[失败] $Message" -ForegroundColor Red
  exit 1
}

if ([string]::IsNullOrWhiteSpace($Gateway) -or [string]::IsNullOrWhiteSpace($Device) -or [string]::IsNullOrWhiteSpace($Token)) {
  Fail '缺少配对信息。请传入 -Gateway / -Device / -Token，或先设置环境变量 DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN。'
}
if ($Gateway -notmatch '^wss://' -and $Gateway -notmatch '^ws://') {
  Fail 'Gateway 必须以 wss:// 开头（本地调试可为 ws://）。'
}
if ($Device -notmatch '^[A-Za-z0-9._-]+$') {
  Fail 'Device 只能包含字母、数字、点、下划线、短横线。'
}
if (-not $InstallDir) {
  if ($env:ProgramData) { $InstallDir = Join-Path $env:ProgramData 'DSH-CUA' }
  else { $InstallDir = Join-Path $env:USERPROFILE 'DSH-CUA' }
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$exeSrc = Join-Path $scriptDir 'dsh-cua-bridge.exe'
if (-not (Test-Path -LiteralPath $exeSrc)) {
  Fail '发布包中缺少 dsh-cua-bridge.exe（应与 install-windows.ps1 位于同一目录）。请先完整解压 Windows 发布包后再运行。'
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin -and $InstallDir -like "$($env:ProgramData)*") {
  Fail "安装到 $env:ProgramData 需要管理员权限。请右键“以管理员身份运行” PowerShell 后重试。"
}

Write-Host '[1/4] 准备安装目录 ...' -ForegroundColor Cyan
try { New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null } catch { Fail "无法创建目录 $InstallDir：$($_.Exception.Message)" }

$exe = Join-Path $InstallDir 'dsh-cua-bridge.exe'
$config = Join-Path $InstallDir 'bridge.json'

# 仅停止安装目录里由本脚本管理的旧 Bridge 进程，避免文件占用
try {
  Get-Process -Name 'dsh-cua-bridge' -ErrorAction SilentlyContinue | ForEach-Object {
    try { if ($_.Path -and ($_.Path -ieq $exe)) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } } catch { }
  }
  Start-Sleep -Milliseconds 500
} catch { }

Write-Host '[2/4] 复制程序并写入配置 ...' -ForegroundColor Cyan
try {
  Copy-Item -LiteralPath $exeSrc -Destination $exe -Force
  foreach ($extra in @('bridge.example.json', 'start-bridge.cmd')) {
    $p = Join-Path $scriptDir $extra
    if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p -Destination (Join-Path $InstallDir $extra) -Force }
  }
  $cfgObj = [ordered]@{ gateway = $Gateway; device = $Device; token = $Token }
  $json = $cfgObj | ConvertTo-Json
  [System.IO.File]::WriteAllText($config, $json + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
} catch { Fail "复制文件或写入配置失败：$($_.Exception.Message)" }

# 收紧配置权限：仅当前用户、SYSTEM、Administrators 可访问（SID 方式，兼容中文系统）
try {
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $config /inheritance:r /grant:r "*${sid}:(F)" '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' | Out-Null
} catch {
  Write-Host "[提示] 未能自动收紧 bridge.json 的 ACL，请手动确认权限：$($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Host '[3/4] 设置登录自启 ...' -ForegroundColor Cyan
$shortcutPath = ''
if (-not $NoAutostart) {
  try {
    if (-not $StartupDir) { $StartupDir = [Environment]::GetFolderPath('Startup') }
    if (-not $StartupDir) { throw '无法定位当前用户的启动文件夹' }
    New-Item -ItemType Directory -Path $StartupDir -Force | Out-Null
    $shortcutPath = Join-Path $StartupDir 'DSH Remote CUA Bridge.lnk'
    $ws = New-Object -ComObject WScript.Shell
    $lnk = $ws.CreateShortcut($shortcutPath)
    $lnk.TargetPath = $exe
    $lnk.Arguments = '--config "' + $config + '"'
    $lnk.WorkingDirectory = $InstallDir
    $lnk.WindowStyle = 7
    $lnk.Description = 'DSH Remote CUA Bridge - device ' + $Device
    $lnk.Save()
  } catch { Fail "创建登录自启快捷方式失败：$($_.Exception.Message)" }
} else {
  $shortcutPath = '(已跳过：-NoAutostart)'
}

Write-Host '[4/4] 启动 Bridge ...' -ForegroundColor Cyan
if ($NoStart) {
  Write-Host ''
  Write-Host '安装完成（未启动：-NoStart）。' -ForegroundColor Green
} else {
  try {
    Start-Process -FilePath $exe -ArgumentList ('--config "' + $config + '"') -WorkingDirectory $InstallDir -WindowStyle Hidden
    Start-Sleep -Seconds 2
    $running = Get-Process -Name 'dsh-cua-bridge' -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -ieq $exe } catch { $false } }
    if (-not $running) {
      Fail '文件已安装，但 Bridge 进程未能保持运行。请双击安装目录的 start-bridge.cmd 查看错误。'
    }
  } catch { Fail "启动 Bridge 失败：$($_.Exception.Message)" }
  Write-Host ''
  Write-Host '安装完成，Bridge 已启动。' -ForegroundColor Green
}

Write-Host "  设备 ID    : $Device"
Write-Host "  安装目录   : $InstallDir"
Write-Host "  配置文件   : $config"
Write-Host "  登录自启   : $shortcutPath"
if (-not $NoStart) {
  Write-Host ''
  Write-Host '请到控制台 → 受控设备 确认设备上线；若需更换配对信息，重新运行本脚本即可。' -ForegroundColor Gray
  Write-Host '提示：Windows Server 必须保持已登录且解锁的交互式桌面会话，锁屏/注销/切换到 Session 0 会导致无法远程截图或操作。' -ForegroundColor Gray
}
exit 0
