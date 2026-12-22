# SPDX-License-Identifier: LicenseRef-MITNC-1.0
#requires -PSEdition Core
# 构建 Windows 原生安装程序（DSHRemoteCUA-Setup-<Version>.exe）
# 依赖：Go 1.21+、dsh-cua-bridge.exe
# 用法：pwsh -File build.ps1 [-BridgeExe <path>] [-Version 1.0.1] [-WindowsGUI]
# 默认构建控制台子系统：GUI 模式启动后调用 FreeConsole 释放双击产生的控制台窗口；
# --silent 模式可正常输出、等待退出，方便自动化部署。
param(
  [string]$BridgeExe = '',
  [string]$Version = '1.0.1',
  [switch]$WindowsGUI
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $BridgeExe) {
  $candidates = @(
    (Join-Path $here '..\..\..\remote-cua\dist\win-x64\dsh-cua-bridge.exe'),
    (Join-Path $env:USERPROFILE 'DSH-CUA\dsh-cua-bridge.exe'),
    (Join-Path $env:ProgramData 'DSH-CUA\dsh-cua-bridge.exe')
  )
  $BridgeExe = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
if (-not $BridgeExe -or -not (Test-Path -LiteralPath $BridgeExe)) { throw '未找到 dsh-cua-bridge.exe，请通过 -BridgeExe 指定路径。' }
$payload = Join-Path $here 'payload'
New-Item -ItemType Directory -Path $payload -Force | Out-Null
$gzPath = Join-Path $payload 'dsh-cua-bridge.exe.gz'
$in = [System.IO.File]::OpenRead((Resolve-Path $BridgeExe))
try {
  $out = [System.IO.File]::Create($gzPath)
  try {
    $gz = New-Object System.IO.Compression.GZipStream($out, [System.IO.Compression.CompressionMode]::Compress)
    try { $in.CopyTo($gz) } finally { $gz.Dispose() }
  } finally { $out.Dispose() }
} finally { $in.Dispose() }
$outDir = Join-Path $here 'dist'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$outExe = Join-Path $outDir ("DSHRemoteCUA-Setup-$Version.exe")
Push-Location $here
try {
  $ldflags = '-s -w'
  if ($WindowsGUI) { $ldflags += ' -H=windowsgui' }
  & go build -trimpath -ldflags $ldflags -o $outExe .
  if ($LASTEXITCODE -ne 0) { throw "go build 失败（exit $LASTEXITCODE）" }
} finally { Pop-Location }
Write-Host "Built: $outExe ($([math]::Round((Get-Item $outExe).Length / 1MB, 2)) MB)"
