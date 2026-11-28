
@echo off
setlocal
title xCord Uninstaller

set "TARGET=%LOCALAPPDATA%\xCord"
set "CLI=%TARGET%\VencordInstallerCli.exe"

echo [xCord] Closing Discord...
taskkill /IM Discord.exe /F >nul 2>&1

echo [xCord] Unpatching Discord...
if exist "%CLI%" (
    set "VENCORD_USER_DATA_DIR=%TARGET%"
    "%CLI%" --uninstall
)

echo [xCord] Removing auto-update tasks...
schtasks /Delete /TN "xCord Auto Update" /F >nul 2>&1
schtasks /Delete /TN "xCord Update Watcher" /F >nul 2>&1

echo [xCord] Uninstalled. Your settings were kept in %TARGET%.
exit /b 0
