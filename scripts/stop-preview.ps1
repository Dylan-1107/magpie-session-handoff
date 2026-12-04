$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$metadataPath = Join-Path $projectRoot 'verification/runtime/preview.json'
if (-not (Test-Path -LiteralPath $metadataPath)) { Write-Output '本项目没有运行中的夹具记录。'; exit 0 }
$previewInfo = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
$previewProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($previewInfo.pid)"
if (-not $previewProcess) { Write-Output '本项目夹具进程已退出。'; exit 0 }
$previewListener = Get-NetTCPConnection -LocalPort $previewInfo.port -State Listen -ErrorAction SilentlyContinue
if ($previewProcess.CommandLine -notlike '*scripts/preview.mjs*' -or $previewListener.OwningProcess -notcontains $previewInfo.pid) {
  throw '夹具进程身份与端口不一致，未停止任何进程。'
}
Stop-Process -Id $previewInfo.pid
Write-Output '已停止本项目夹具服务。'
