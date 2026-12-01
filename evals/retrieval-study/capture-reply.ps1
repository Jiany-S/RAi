param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$ApprovalPath,
    [switch]$NoCodeBlock,
    [string]$ExpectedText,
    [ValidateRange(1, 3600)][int]$TimeoutSeconds = 120,
    [ValidateRange(1, 1000)][int]$PollMilliseconds = 100,
    [scriptblock]$ReadClipboard = { Get-Clipboard -Raw }
)

$ErrorActionPreference = 'Stop'
if ($NoCodeBlock -and [string]::IsNullOrWhiteSpace($ExpectedText)) {
    throw 'NO_CODE_BLOCK_REQUIRES_EXPECTED_TEXT'
}
if (-not $NoCodeBlock -and $PSBoundParameters.ContainsKey('ExpectedText')) {
    throw 'EXPECTED_TEXT_REQUIRES_NO_CODE_BLOCK'
}

$utf8 = [Text.UTF8Encoding]::new($false, $true)
$directory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$parent = [IO.Path]::GetDirectoryName($directory)
if (-not [IO.Directory]::Exists($parent)) { throw 'CAPTURE_PARENT_MISSING' }
New-Item -ItemType Directory -Path $directory | Out-Null

function Write-Reply([string]$Name, [string]$Value) {
    $bytes = $utf8.GetBytes($Value)
    $stream = [IO.File]::Open((Join-Path $directory $Name), [IO.FileMode]::CreateNew)
    try {
        $stream.Write($bytes, 0, $bytes.Length)
    } finally {
        $stream.Dispose()
    }
    Write-Host "$Name $($bytes.Length) bytes"
}

function ConvertTo-MatchingLines([string]$Text) {
    return $Text.Replace("`r`n", "`n").TrimEnd([char]10)
}

function Test-ContainsCode([string]$Whole, [string]$Code) {
    $wholeLines = ConvertTo-MatchingLines $Whole
    $codeLines = ConvertTo-MatchingLines $Code
    if ($codeLines.Length -eq 0) { return $false }
    # Comparison only. The two saved copies retain their exact bytes.
    return ("`n" + $wholeLines + "`n").Contains("`n" + $codeLines + "`n")
}

$last = [string](& $ReadClipboard)
function Wait-Reply([string]$Phase, [string]$Previous, [string]$Code) {
    Write-Host "WAIT $Phase"
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $seen = $Previous
    while ($clock.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
        $candidate = [string](& $ReadClipboard)
        if (-not [string]::Equals($candidate, $seen, [StringComparison]::Ordinal)) {
            $seen = $candidate
            if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
            if ($candidate -match '(?i)capture-reply[.]ps1') {
                Write-Host 'REJECT COMMAND'
            } elseif ($Phase -eq 'CODE' -and $candidate -match '(?m)^[ \t]*\x60{3,}(?:json)?[ \t]*\r?\n') {
                Write-Host 'REJECT WHOLE_BEFORE_CODE'
            } elseif ($Phase -eq 'WHOLE' -and -not $NoCodeBlock -and
                [string]::Equals((ConvertTo-MatchingLines $candidate),
                    (ConvertTo-MatchingLines $Code), [StringComparison]::Ordinal)) {
                Write-Host 'REJECT IDENTICAL'
            } elseif ($Phase -eq 'WHOLE' -and
                (($NoCodeBlock -and -not $candidate.Contains($ExpectedText)) -or
                 (-not $NoCodeBlock -and -not (Test-ContainsCode $candidate $Code)))) {
                Write-Host 'REJECT UNRELATED'
            } else {
                return $candidate
            }
        }
        Start-Sleep -Milliseconds $PollMilliseconds
    }
    throw "CAPTURE_TIMEOUT_$Phase"
}

$codeArgument = '--no-code-block'
$code = ''
if (-not $NoCodeBlock) {
    $code = Wait-Reply 'CODE' $last ''
    Write-Reply 'code.clipboard.reply' $code
    $codeArgument = Join-Path $directory 'code.clipboard.reply'
    $last = $code
}
$whole = Wait-Reply 'WHOLE' $last $code
Write-Reply 'whole.clipboard.reply' $whole
if ($ApprovalPath) {
    $comparator = Join-Path $PSScriptRoot 'dual-copy-capture.ts'
    $capture = Join-Path $directory 'capture'
    & node --import tsx $comparator $ApprovalPath (Join-Path $directory 'whole.clipboard.reply') $codeArgument $capture
    $status = $LASTEXITCODE
    if (Test-Path -LiteralPath (Join-Path $capture 'capture.json') -PathType Leaf) {
        Write-Host ('CAPTURE_DIRECTORY "' + $capture + '"')
    }
    if ($status -ne 0) { throw "CAPTURE_COMPARISON_EXIT_$status" }
}
