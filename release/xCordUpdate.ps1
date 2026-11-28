[CmdletBinding()]
param(
    [string]$Target = (Join-Path $env:LOCALAPPDATA "xCord"),
    [switch]$CheckOnly
)

$api = "https://api.github.com/repos/morveuxfr/xcord/contents/release"
$headers = @{ "User-Agent" = "xCord-Updater" }
$rev = {
    param($v)
    if ($v -match "-r(\d+)@") { [int]$matches[1] } else { 0 }
}

function Test-UpdateNeeded {
    param($manifest)

    $local = ""
    $localPath = Join-Path $Target "dist\version.txt"
    if (Test-Path $localPath) { $local = (Get-Content $localPath -Raw).Trim() }

    $remoteRev = & $rev $manifest.version
    $localRev = & $rev $local

    if ($remoteRev -gt $localRev) { return $true }
    if ($remoteRev -lt $localRev) { return $false }

    foreach ($f in $manifest.files) {
        $out = Join-Path $Target $f.dest
        if (-not (Test-Path $out)) { return $true }
        $hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($hash -ne $f.sha256.ToLowerInvariant()) { return $true }
    }

    return $false
}

try {
    $response = Invoke-RestMethod -Uri ($api + "/manifest.json") -Headers $headers -UseBasicParsing -ErrorAction Stop
    $manifest = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($response.content -replace "\s", ""))) | ConvertFrom-Json

    if (-not (Test-UpdateNeeded $manifest)) {
        Write-Host "CURRENT"
        exit 0
    }

    if ($CheckOnly) {
        Write-Host "UPDATE"
        exit 2
    }

    foreach ($f in $manifest.files) {
        $out = Join-Path $Target $f.dest
        $dir = Split-Path $out -Parent
        if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }

        $fileResponse = Invoke-RestMethod -Uri ($api + "/" + $f.name) -Headers $headers -UseBasicParsing -ErrorAction Stop
        [IO.File]::WriteAllBytes($out, [Convert]::FromBase64String(($fileResponse.content -replace "\s", "")))

        if ($f.sha256) {
            $hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($hash -ne $f.sha256.ToLowerInvariant()) {
                throw ("Hash mismatch: " + $f.name)
            }
        }
    }

    Set-Content -Path (Join-Path $Target "dist\version.txt") -Value $manifest.version -NoNewline

    try {
        $watchCmd = Join-Path $Target "watch.cmd"
        if (Test-Path $watchCmd) {
            $taskCommand = '"' + $watchCmd + '"'
            & schtasks /Create /TN "xCord Update Watcher" /TR $taskCommand /SC ONLOGON /RL LIMITED /F | Out-Null
            $query = & schtasks /Query /TN "xCord Update Watcher" /FO CSV /NH | Out-String
            if ($query -notmatch "Running") {
                & schtasks /Run /TN "xCord Update Watcher" | Out-Null
            }
        }
    } catch {
        Write-Host ("Watcher install skipped: " + $_.Exception.Message)
    }

    Write-Host ("UPDATED " + $manifest.version)
    exit 0
} catch {
    Write-Host ("SKIP " + $_.Exception.Message)
    exit 0
}
