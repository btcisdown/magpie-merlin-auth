param([Parameter(Mandatory=$true)][string]$Uri)
$ErrorActionPreference = 'SilentlyContinue'
if ($Uri.Length -gt 16384) { exit 2 }
if ($Uri -notmatch '^(merlin|core)://auth[/?]') { exit 3 }
Set-Clipboard -Value $Uri
$marker = Join-Path $env:TEMP 'magpie-merlin-callback.txt'
Set-Content -LiteralPath $marker -Value $Uri -NoNewline -Encoding UTF8
exit 0
