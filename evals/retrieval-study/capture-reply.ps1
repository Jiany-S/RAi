param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$ApprovalPath,
    [switch]$NoCodeBlock,
    [string]$ExpectedText,
    [Nullable[DateTimeOffset]]$DeadlineUtc,
    [scriptblock]$GetUtc = { [DateTimeOffset]::UtcNow },
    [ValidateRange(1, 3600)][int]$TimeoutSeconds = 600,
    [ValidateRange(1, 1000)][int]$PollMilliseconds = 100,
    [scriptblock]$ReadClipboard = { Get-Clipboard -Raw },
    [scriptblock]$WriteClipboard = { param([string]$Text) Set-Clipboard -Value $Text },
    [scriptblock]$ChooseCandidate = { param([bool]$WholeOnly)
        $choices = if ($WholeOnly) { 'whole, second, submit, abort' } else { 'code, whole, submit, abort' }
        Read-Host "Confirm the selected copies ($choices)"
    },
    [scriptblock]$GetMonotonicSeconds = {
        [Diagnostics.Stopwatch]::GetTimestamp() / [double][Diagnostics.Stopwatch]::Frequency
    }
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if ($NoCodeBlock -and [string]::IsNullOrWhiteSpace($ExpectedText)) {
    throw 'NO_CODE_BLOCK_REQUIRES_EXPECTED_TEXT'
}
if (-not $NoCodeBlock -and $PSBoundParameters.ContainsKey('ExpectedText')) {
    throw 'EXPECTED_TEXT_REQUIRES_NO_CODE_BLOCK'
}

function Assert-CaptureWindow {
    if ($null -ne $DeadlineUtc -and (& $GetUtc) -ge $DeadlineUtc) {
        throw 'MEASURED_DEADLINE_REACHED'
    }
}

Assert-CaptureWindow
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$directory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$parent = [IO.Path]::GetDirectoryName($directory)
if (-not [IO.Directory]::Exists($parent)) { throw 'CAPTURE_PARENT_MISSING' }
New-Item -ItemType Directory -Path $directory | Out-Null

function Test-OperatorText([string]$Text) {
    $trimmed = $Text.Trim()
    if ($trimmed -match '^(?:send(?:[ \t]|$)|(?:stop|code|whole|second|submit|abort)$|CAPTURE_DIRECTORY(?:[ \t]|$)|node(?:\.exe)?[ \t]+--import[ \t]+tsx\b)' -or
        $trimmed -match '^(?:[&.][ \t]*)?["'']?(?:[^"''\r\n]+[/\\])?(?:capture-reply|save-clipboard)\.ps1(?:["'' \t]|$)' -or
        $trimmed -match '^\$kit[ \t]*=[ \t]*["'']?evals[/\\]retrieval-study\b' -or
        $trimmed -match '^(?:NEW_RESPONSE_DIRECTORY|FROZEN_APPROVAL\.json|--capture-approval=.+)$') {
        return $true
    }

    $path = $trimmed.Trim([char[]]@('"', "'"))
    return (
        $path -match '^(?:[a-z]:[\\/]|\\\\|/|\.{1,2}[\\/])' -or
        ($path -notmatch '\s[/\\]|[/\\]\s' -and $path -match '^(?:[\w. ()-]+[/\\])+[\w. ()-]+[/\\]?$') -or
        $path -match '^[\w.()-]+\.(?:reply|ps1|ts|json|txt)$'
    )
}

function Save-Candidate([string]$Phase, [int]$Number) {
    Assert-CaptureWindow
    & $WriteClipboard '' | Out-Null
    Write-Host "WAIT $($Phase.ToUpperInvariant())"
    $deadline = (& $GetMonotonicSeconds) + $TimeoutSeconds
    $seen = ''
    while ((& $GetMonotonicSeconds) -lt $deadline) {
        Assert-CaptureWindow
        $candidate = [string](& $ReadClipboard)
        Assert-CaptureWindow
        if (-not [string]::Equals($candidate, $seen, [StringComparison]::Ordinal)) {
            $seen = $candidate
            # A single trailing line ending terminates a line. Save the original bytes.
            $singleLine = ($candidate -replace '(?:\r\n|\r|\n)\z', '') -notmatch '[\r\n]'
            if (-not $singleLine -or -not [string]::IsNullOrWhiteSpace($candidate)) {
                if ($singleLine -and (Test-OperatorText $candidate)) {
                    Write-Host 'REJECT OPERATOR_TEXT'
                } elseif ($NoCodeBlock -and -not $candidate.Contains($ExpectedText)) {
                    Write-Host 'REJECT NO_CODE_MARKER_MISMATCH'
                } else {
                    $stem = if ($Number -eq 1) { $Phase } else { '{0}-{1:00}' -f $Phase, $Number }
                    $name = "$stem.clipboard.reply"
                    $path = Join-Path $directory $name
                    $bytes = $utf8.GetBytes($candidate)
                    $stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew)
                    try {
                        $stream.Write($bytes, 0, $bytes.Length)
                    } finally {
                        $stream.Dispose()
                    }
                    Write-Host "$name $($bytes.Length) bytes"
                    return $path
                }
            }
        }
        Start-Sleep -Milliseconds $PollMilliseconds
    }
    throw "CAPTURE_TIMEOUT_$($Phase.ToUpperInvariant())"
}

$codeNumber = 1
$wholeNumber = 1
$secondPath = $null
if (-not $NoCodeBlock) { $secondPath = Save-Candidate 'code' $codeNumber }
$wholePath = Save-Candidate 'whole' $wholeNumber
if ($NoCodeBlock) { $secondPath = Save-Candidate 'whole-second' $codeNumber }
while ($true) {
    Write-Host ('CURRENT ' + [IO.Path]::GetFileName($wholePath) + ' ' + [IO.Path]::GetFileName($secondPath))
    $choice = ([string](& $ChooseCandidate $NoCodeBlock.IsPresent)).Trim()
    Assert-CaptureWindow
    if ($choice -eq 'submit') { break }
    if ($choice -eq 'abort') { throw 'CAPTURE_ABORTED' }
    if ($choice -eq 'whole') {
        $wholePath = Save-Candidate 'whole' (++$wholeNumber)
    } elseif ($choice -eq 'code' -and -not $NoCodeBlock) {
        $secondPath = Save-Candidate 'code' (++$codeNumber)
    } elseif ($choice -eq 'second' -and $NoCodeBlock) {
        $secondPath = Save-Candidate 'whole-second' (++$codeNumber)
    }
}

if ($ApprovalPath) {
    $comparator = Join-Path $PSScriptRoot 'dual-copy-capture.ts'
    $capture = Join-Path $directory 'capture'
    [string[]]$mode = if ($NoCodeBlock) { @('--whole-pair') } else { @() }
    & node --import tsx $comparator $ApprovalPath $wholePath $secondPath $capture @mode
    $status = $LASTEXITCODE
    Assert-CaptureWindow
    if (Test-Path -LiteralPath (Join-Path $capture 'capture.json') -PathType Leaf) {
        Write-Host ('CAPTURE_DIRECTORY "' + $capture + '"')
    }
    if ($status -ne 0) { throw "CAPTURE_COMPARISON_EXIT_$status" }
}
