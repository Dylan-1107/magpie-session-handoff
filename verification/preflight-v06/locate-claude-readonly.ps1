# 仅按文件名定位 Claude Code；不读取凭据、设置或会话内容，不启动桌面程序。
$ErrorActionPreference = 'Stop'
$reportRoot = $PSScriptRoot
$scanRoots = @('D:\', 'C:\Users\11829\AppData\Local', 'C:\Users\11829\AppData\Roaming', 'C:\Users\11829\.local', 'C:\Users\11829\.claude', 'C:\Program Files', 'C:\Program Files (x86)')
$scanResults = @()
foreach ($scanRoot in $scanRoots) {
    if (-not (Test-Path -LiteralPath $scanRoot)) {
        $scanResults += [ordered]@{root=$scanRoot; exists=$false}
        continue
    }
    $found = @(& rg --files --hidden $scanRoot -g '*claude*.exe' -g 'claude.cmd' -g 'claude.ps1' -g '**/@anthropic-ai/**/cli.js' -g '!**/sessions/**' -g '!**/Cache/**' -g '!**/cache/**' -g '!**/.git/**' 2>$null)
    $scanResults += [ordered]@{root=$scanRoot; exists=$true; exit=$LASTEXITCODE; paths=$found}
}
[ordered]@{at=(Get-Date -Format o); method='rg文件名；排除会话/cache/git；部分受保护目录不可读，结果不能证明电脑没有Claude Code'; results=$scanResults} |
    ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $reportRoot 'claude-locator.json') -Encoding utf8
Write-Output ('定位结果已保存到 ' + (Join-Path $reportRoot 'claude-locator.json'))
