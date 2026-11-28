[CmdletBinding()]
param(
    [string]$Target = (Join-Path $env:LOCALAPPDATA "xCord")
)

$ErrorActionPreference = "SilentlyContinue"
$checker = Join-Path $Target "xCordUpdate.ps1"
$updater = Join-Path $Target "update.cmd"

function Get-DiscordIds {
    @(Get-Process -Name Discord -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
}

function Get-DiscordExe {
    $root = Join-Path $env:LOCALAPPDATA "Discord"
    Get-ChildItem -Path $root -Directory -Filter "app-*" -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "Discord.exe" } |
        Where-Object { Test-Path $_ } |
        Sort-Object |
        Select-Object -Last 1
}

$known = Get-DiscordIds

while ($true) {
    Start-Sleep -Seconds 3

    $current = Get-DiscordIds
    $new = @($current | Where-Object { $_ -notin $known })

    if ($new.Count -gt 0) {
        Start-Sleep -Seconds 3
        $current = Get-DiscordIds

        if ($current.Count -gt 0) {
            $LASTEXITCODE = 0
            & powershell -NoProfile -ExecutionPolicy Bypass -File $checker -Target $Target -CheckOnly | Out-Null

            if ($LASTEXITCODE -eq 2) {
                & $updater --silent
                Start-Sleep -Seconds 3

                if ((Get-DiscordIds).Count -eq 0) {
                    $exe = Get-DiscordExe
                    if ($exe) { Start-Process -FilePath $exe }
                }

                Start-Sleep -Seconds 10
            }
        }
    }

    $known = Get-DiscordIds
}
