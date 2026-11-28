
@echo off
setlocal EnableExtensions EnableDelayedExpansion
title xCord Installer

set "SRC=%~dp0"
set "TARGET=%LOCALAPPDATA%\xCord"
set "CLI=%TARGET%\VencordInstallerCli.exe"
set "BRANCH=auto"
set "NO_RESTART=0"
set "SILENT=0"

:parse
if "%~1"=="" goto :parsed
if /I "%~1"=="--no-restart" set "NO_RESTART=1"
if /I "%~1"=="--silent" set "SILENT=1"
if /I "%~1"=="--stable" set "BRANCH=stable"
if /I "%~1"=="--ptb" set "BRANCH=ptb"
if /I "%~1"=="--canary" set "BRANCH=canary"
shift
goto :parse
:parsed

echo [xCord] Installing to %TARGET%
mkdir "%TARGET%\dist" 2>nul
mkdir "%TARGET%\settings" 2>nul
if not exist "%TARGET%\settings\settings.json" if exist "%USERPROFILE%\Vencord\settings" xcopy /E /I /Y "%USERPROFILE%\Vencord\settings\*" "%TARGET%\settings\" >nul
if not exist "%TARGET%\settings\settings.json" if exist "%APPDATA%\xCord\settings" xcopy /E /I /Y "%APPDATA%\xCord\settings\*" "%TARGET%\settings\" >nul
if exist "%SRC%version.txt" (
    if exist "%SRC%*.js" copy /Y "%SRC%*.js" "%TARGET%\dist\" >nul
    if exist "%SRC%*.css" copy /Y "%SRC%*.css" "%TARGET%\dist\" >nul
    if exist "%SRC%*.txt" copy /Y "%SRC%*.txt" "%TARGET%\dist\" >nul
    if exist "%SRC%VencordInstallerCli.exe" copy /Y "%SRC%VencordInstallerCli.exe" "%TARGET%\" >nul
    copy /Y "%SRC%version.txt" "%TARGET%\dist\" >nul
)
copy /Y "%SRC%install.cmd" "%TARGET%\" >nul
copy /Y "%SRC%update.cmd" "%TARGET%\" >nul
copy /Y "%SRC%uninstall.cmd" "%TARGET%\" >nul

echo [xCord] Checking remote update...
powershell -NoProfile -ExecutionPolicy Bypass -Command "& { $api='https://api.github.com/repos/morveuxfr/xcord/contents/release'; $target='%TARGET%'; $headers=@{ 'User-Agent'='xCord-Updater' }; try { $manifestResponse = Invoke-RestMethod -Uri ($api + '/manifest.json') -Headers $headers -UseBasicParsing -ErrorAction Stop; $m = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($manifestResponse.content -replace '\s',''))) | ConvertFrom-Json; $local = ''; if (Test-Path ($target + '/dist/version.txt')) { $local = (Get-Content ($target + '/dist/version.txt') -Raw).Trim() }; $rev={param($v) if ($v -match '-r(\d+)@') { [int]$matches[1] } else { 0 }}; if ($m.version -eq $local -or (& $rev $m.version) -le (& $rev $local)) { Write-Host '[xCord] Already up to date.'; exit 0 }; foreach ($f in $m.files) { $out = Join-Path $target $f.dest; $dir = Split-Path $out -Parent; if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }; $fileResponse = Invoke-RestMethod -Uri ($api + '/' + $f.name) -Headers $headers -UseBasicParsing -ErrorAction Stop; [IO.File]::WriteAllBytes($out, [Convert]::FromBase64String(($fileResponse.content -replace '\s',''))); if ($f.sha256) { $hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLowerInvariant(); if ($hash -ne $f.sha256.ToLowerInvariant()) { throw ('Hash mismatch: ' + $f.name) } } }; Set-Content -Path ($target + '/dist/version.txt') -Value $m.version -NoNewline; Write-Host ('[xCord] Remote update installed: ' + $m.version) } catch { Write-Host ('[xCord] Remote update skipped: ' + $_.Exception.Message) } }"

echo [xCord] Closing Discord...
taskkill /IM Discord.exe /F >nul 2>&1

echo [xCord] Renaming data folders...
if exist "%APPDATA%\Vencord" if not exist "%APPDATA%\xCord" move "%APPDATA%\Vencord" "%APPDATA%\xCord" >nul 2>&1
if exist "%APPDATA%\VencordData" if not exist "%APPDATA%\xCordData" move "%APPDATA%\VencordData" "%APPDATA%\xCordData" >nul 2>&1
if exist "%LOCALAPPDATA%\Vencord" if not exist "%LOCALAPPDATA%\xCord" move "%LOCALAPPDATA%\Vencord" "%LOCALAPPDATA%\xCord" >nul 2>&1
if exist "%LOCALAPPDATA%\VencordData" if not exist "%LOCALAPPDATA%\xCordData" move "%LOCALAPPDATA%\VencordData" "%LOCALAPPDATA%\xCordData" >nul 2>&1

echo [xCord] Patching Discord...
set "VENCORD_USER_DATA_DIR=%TARGET%"
set "VENCORD_DEV_INSTALL=1"
"%CLI%" --install -branch %BRANCH%
if errorlevel 1 goto :fail

echo [xCord] Installing auto-update task...
set "TASK_CMD=\"%TARGET%\update.cmd\" --silent"
schtasks /Create /TN "xCord Auto Update" /TR "!TASK_CMD!" /SC ONLOGON /RL LIMITED /F >nul
if errorlevel 1 goto :fail

if "%NO_RESTART%"=="1" goto :done
tasklist /FI "IMAGENAME eq Discord.exe" | find /I "Discord.exe" >nul
if not errorlevel 1 goto :done

echo [xCord] Relaunching Discord...
set "DISCORD_EXE="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$root = Join-Path $env:LOCALAPPDATA 'Discord'; Get-ChildItem -Path $root -Directory -Filter 'app-*' -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName 'Discord.exe' } | Where-Object { Test-Path $_ } | Sort-Object | Select-Object -Last 1"`) do set "DISCORD_EXE=%%I"
if defined DISCORD_EXE start "" "%DISCORD_EXE%"

:done
echo [xCord] Done.
exit /b 0

:fail
echo [xCord] Failed.
exit /b 1
