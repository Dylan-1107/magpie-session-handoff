param(
  [Parameter(Mandatory)][string]$Page,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9-]+$')][string]$Name,
  [switch]$Full
)
$ErrorActionPreference = 'Stop'
$orcaCli = if ($env:ORCA_CLI_COMMAND) { $env:ORCA_CLI_COMMAND } else { (Get-Command orca -ErrorAction Stop).Source }
$projectRoot = Split-Path $PSScriptRoot -Parent
$captureArgs = @('screenshot')
if ($Full) { $captureArgs = @('full-screenshot') }
$raw = & $orcaCli @captureArgs --page $Page --json | Out-String
$reply = $raw | ConvertFrom-Json
if (-not $reply.ok) { throw ('浏览器截图未成功：' + $reply.error.code + ' ' + $reply.error.message) }
$result = $reply.result
$sourcePath = $result.path
if (-not $sourcePath) { $sourcePath = $result.screenshotPath }
if (-not $sourcePath) { throw ('未知截图返回字段：' + ($result.PSObject.Properties.Name -join ', ')) }
$destination = Join-Path $projectRoot ('verification/' + $Name + '.png')
New-Item -ItemType Directory -Path (Split-Path $destination) -Force | Out-Null
Copy-Item -LiteralPath $sourcePath -Destination $destination -Force
Write-Output $destination
