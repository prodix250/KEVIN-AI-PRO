@echo off
cd /d "C:\KEVIN AI PRO"
if errorlevel 1 (
    echo [ERROR] Could not open directory: C:\KEVIN AI PRO
    goto FAIL
)

echo ==================================================
echo   Izi AI - Windows PC App (.exe) Build
echo ==================================================
echo.

echo [1/4] Syncing repository with origin/main...
git merge --abort >nul 2>&1
git fetch origin
if errorlevel 1 (
    echo [ERROR] git fetch origin failed.
    goto FAIL
)
git reset --hard origin/main
if errorlevel 1 (
    echo [ERROR] git reset --hard origin/main failed.
    goto FAIL
)

echo.
echo [2/4] Building web assets...
call npm run build
if errorlevel 1 (
    echo [ERROR] npm run build failed.
    goto FAIL
)

echo.
echo [3/4] Building Windows PC installer...
cd /d "C:\KEVIN AI PRO\electron"
if errorlevel 1 (
    echo [ERROR] Could not open directory: C:\KEVIN AI PRO\electron
    goto FAIL
)
call npm run build:win
if errorlevel 1 (
    echo [ERROR] npm run build:win failed.
    goto FAIL
)

cd /d "C:\KEVIN AI PRO"
if errorlevel 1 (
    echo [ERROR] Could not return to directory: C:\KEVIN AI PRO
    goto FAIL
)

echo.
echo [4/4] Launching newest setup installer...
if not exist "electron\dist-electron\*Setup*.exe" (
    echo [ERROR] No *Setup*.exe installer found in electron\dist-electron\.
    goto FAIL
)
for /f "delims=" %%F in ('dir /b /o-d "electron\dist-electron\*Setup*.exe"') do (
    start "" "electron\dist-electron\%%F"
    goto DONE_INSTALL
)
:DONE_INSTALL

echo.
echo ==================================================
echo   WINDOWS PC BUILD COMPLETE!
echo ==================================================
pause
exit /b 0

:FAIL
echo.
echo ==================================================
echo   WINDOWS PC BUILD FAILED!
echo   Check the error message above.
echo ==================================================
pause
exit /b 1
