param(
  [Parameter(Mandatory)][string]$Page,
  [ValidateSet('light','dark')][string]$Theme = 'light',
  [string]$Prefix = 'dev',
  [switch]$Hosted
)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$orca = $env:ORCA_CLI_COMMAND
if (-not $orca) { throw '当前会话未提供 Orca CLI' }
function Invoke-Orca([string[]]$Arguments) {
  $text = & $orca @Arguments --json
  $result = $text | ConvertFrom-Json
  if (-not $result.ok) { throw ($text -join "`n") }
  return $result.result
}
$expression = if ($Hosted) {
  "(() => { const frame = [...document.querySelectorAll('iframe')].find(f => /session-handoff/.test(f.src)); if (!frame) return {error:'缺少会话交接 frame'}; frame.contentWindow.postMessage({magpie:1,event:'theme',data:{dark:$($Theme -eq 'dark' | ConvertTo-Json -Compress),lang:'zh'}}, '*'); return {theme:'$Theme'}; })()"
} else { "document.documentElement.dataset.theme='$Theme'" }
$themeResult = Invoke-Orca @('eval','--page',$Page,'--expression',$expression)
if ($themeResult.error) { throw $themeResult.error }
if (-not $Hosted) {
  foreach ($view in @('overview','sessions','summary','documents','settings')) {
    $null = Invoke-Orca @('eval','--page',$Page,'--expression',"document.querySelector('[data-view=$view]').click(); true")
    $null = Invoke-Orca @('wait','--page',$Page,'--selector','h1')
    $shot = Invoke-Orca @('full-screenshot','--page',$Page)
    Copy-Item -LiteralPath $shot.path -Destination (Join-Path $projectDir "verification\$Prefix-$view-$Theme.png") -Force
  }
}
Write-Output "浏览器检查：$Prefix / $Theme"
