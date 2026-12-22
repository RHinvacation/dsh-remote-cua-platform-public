# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# DSH Remote CUA Platform - Windows Server / Windows 10/11 受控端一键部署引导
# 由 PowerShell 一键命令通过 iex 执行（兼容 Windows PowerShell 5.1 / PowerShell 7）。
# 环境变量：
#   DSH_GATEWAY / DSH_DEVICE / DSH_TOKEN  必填：云端网关地址、设备 ID、一次性配对 token
#   GITHUB_TOKEN                          可选：访问镜像或私有仓库时需要 Contents:Read 权限的 PAT
#   DSH_VERSION                           可选：发布版本，默认 1.0.1

$ErrorActionPreference = 'Stop'
$repo = 'RHinvacation/dsh-remote-cua-platform-public'
$version = '1.0.1'
if ($env:DSH_VERSION) { $version = $env:DSH_VERSION }
$ghToken = $env:GITHUB_TOKEN
$version = $version.TrimStart('v')

function Stop-Bootstrap([string]$msg) {
  Write-Host ''
  Write-Host "[失败] $msg" -ForegroundColor Red
  throw $msg
}

if (-not $env:DSH_GATEWAY -or -not $env:DSH_DEVICE -or -not $env:DSH_TOKEN) {
  Stop-Bootstrap '请先设置环境变量 DSH_GATEWAY、DSH_DEVICE、DSH_TOKEN（配对信息来自控制台 → 受控设备）。'
}

$headers = @{
  'User-Agent'          = 'dsh-bootstrap'
  'Accept'              = 'application/vnd.github+json'
  'X-GitHub-Api-Version' = '2022-11-28'
}
if ($ghToken) { $headers['Authorization'] = 'Bearer ' + $ghToken }

Write-Host "[DSH] 获取 v$version 发布信息 ..." -ForegroundColor Cyan
try {
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/tags/v$version" -Headers $headers
} catch {
  Stop-Bootstrap "无法读取发布 v$version：$($_.Exception.Message)。请确认网络、Release v$version 与仓库可见性。"
}

$asset = $release.assets | Where-Object { $_.name -match 'windows-x64.*\.zip$' } | Select-Object -First 1
if (-not $asset) { Stop-Bootstrap "发布 v$version 中没有找到 Windows 发布包（*windows-x64*.zip）。" }

$work = Join-Path $env:TEMP ('dsh-cua-release-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work -Force | Out-Null
$zip = Join-Path $work $asset.name
try {
  Write-Host "[DSH] 下载 $($asset.name) ..." -ForegroundColor Cyan
  $dlHeaders = @{
    'User-Agent' = 'dsh-bootstrap'
    'Accept'     = 'application/octet-stream'
  }
  if ($ghToken) { $dlHeaders['Authorization'] = 'Bearer ' + $ghToken }
  Invoke-WebRequest -Uri $asset.url -Headers $dlHeaders -OutFile $zip -UseBasicParsing
  Write-Host '[DSH] 解压并安装 ...' -ForegroundColor Cyan
  Expand-Archive -Path $zip -DestinationPath $work -Force
  $installer = Get-ChildItem -Path $work -Recurse -Filter 'install-windows.ps1' | Select-Object -First 1
  if (-not $installer) { Stop-Bootstrap '发布包中未找到 install-windows.ps1。' }
  & $installer.FullName
  if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw "installer exit code $LASTEXITCODE" }
} catch {
  if ($_.Exception.Message -notmatch '^installer exit code') {
    Write-Host "[失败] 下载或执行安装失败：$($_.Exception.Message)" -ForegroundColor Red
  }
  throw $_.Exception
} finally {
  Remove-Item -Path $work -Recurse -Force -ErrorAction SilentlyContinue
}
