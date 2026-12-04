# 使用工作区夹具启动隐藏的开发服务，不读写生产状态。
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$fixtureDir = Get-ChildItem -LiteralPath (Join-Path $projectDir 'verification\tmp') -Directory -Filter 'service-*' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $fixtureDir) { throw '请先运行现有 npm test 创建夹具' }
$privateDir = Join-Path $projectDir 'verification\private'
New-Item -ItemType Directory -Path $privateDir -Force | Out-Null
$options = (Get-Content -LiteralPath (Join-Path $projectDir 'package.json') -Raw | ConvertFrom-Json).magpie.options
$options.servicePort = 3492
$options.machineName = '开发验收'
$previousWork = $env:MAGPIE_HANDOFF_WORKDIR
$previousOptions = $env:MAGPIE_HANDOFF_OPTIONS
try {
  $env:MAGPIE_HANDOFF_WORKDIR = $fixtureDir.FullName
  $env:MAGPIE_HANDOFF_OPTIONS = $options | ConvertTo-Json -Depth 8 -Compress
  $process = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'service.mjs' -WorkingDirectory $projectDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectDir 'verification\logs\dev-service.txt') -RedirectStandardError (Join-Path $projectDir 'verification\logs\dev-service-error.txt') -PassThru
} finally {
  $env:MAGPIE_HANDOFF_WORKDIR = $previousWork
  $env:MAGPIE_HANDOFF_OPTIONS = $previousOptions
}
$process.Id | Set-Content -LiteralPath (Join-Path $privateDir 'dev-service.pid')
Write-Output "开发服务已启动，pid=$($process.Id)，端口=3492"
