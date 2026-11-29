param(
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]{0,63}$')][string]$CheckId,
    [Parameter(Mandatory)][ValidateSet('valid','malformed','bootstrap-attach','bootstrap-paste','batch-attach','batch-paste')][string]$Fixture
)
$ErrorActionPreference = 'Stop'
$text = Get-Clipboard -Raw
if ($null -eq $text) { throw 'Clipboard contains no text.' }
$bytes = [Text.UTF8Encoding]::new($false, $true).GetBytes($text)
$worktree = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$directory = Join-Path $worktree "results/retrieval-study/exports/$CheckId"
[IO.Directory]::CreateDirectory($directory) | Out-Null
$file = Join-Path $directory "$Fixture.clipboard.reply"
$stream = [IO.File]::Open($file, [IO.FileMode]::CreateNew)
try {
    $stream.Write($bytes, 0, $bytes.Length)
} finally {
    $stream.Dispose()
}
Get-Item -LiteralPath $file | Select-Object FullName, Length
Get-FileHash -LiteralPath $file -Algorithm SHA256 | Select-Object -ExpandProperty Hash
