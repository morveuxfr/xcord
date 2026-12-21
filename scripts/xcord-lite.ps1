$ErrorActionPreference = "Stop"
$discordUrl = "https://discord.com/app"
$programFilesX86 = [Environment]::GetFolderPath("ProgramFilesX86")
$edgeCandidates = @(
    (Join-Path $env:ProgramFiles "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path $programFilesX86 "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path $env:LOCALAPPDATA "Microsoft\Edge\Application\msedge.exe")
) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) }
$edge = $edgeCandidates | Select-Object -First 1

if ($edge) {
    # A new window reuses the normal Edge profile and its existing Discord web login.
    Start-Process -FilePath $edge -ArgumentList @("--new-window", $discordUrl)
} else {
    # Fall back to the user's default browser when Edge is not installed.
    Start-Process -FilePath $discordUrl
}
