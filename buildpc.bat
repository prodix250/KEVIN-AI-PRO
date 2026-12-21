@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ==================================================
echo   Izi AI - Windows PC App (.exe) Build
echo ==================================================
echo.

echo [1/4] Pulling latest updates from GitHub (origin main)...
if exist ".git" (
  git pull origin main
  if errorlevel 1 (
    echo [ERROR] git pull origin main failed. Please resolve any Git issues and try again.
    goto :fail
  )
) else (
  echo [INFO] No .git directory found. Skipping git pull.
)

echo.
echo [2/4] Installing root dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] Root npm install failed.
  goto :fail
)

echo.
echo [3/4] Cleaning stale outputs and building Vite web assets (dist)...
taskkill /F /IM "Izi AI.exe" >nul 2>nul
if exist "dist" rmdir /s /q "dist"
if exist "electron\dist" rmdir /s /q "electron\dist"
if exist "electron\dist-electron" rmdir /s /q "electron\dist-electron"
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed.
  goto :fail
)

echo.
echo [4/4] Installing Electron dependencies and building Windows .exe installer...
REM Note: electron/package.json bundles ../dist directly via extraResources, so no "cap copy electron" is needed.
if not exist "electron\package.json" (
  echo [ERROR] electron\package.json not found.
  goto :fail
)
pushd "electron"
call npm install
if errorlevel 1 (
  popd
  echo [ERROR] electron npm install failed.
  goto :fail
)

call npx electron-builder --win
if errorlevel 1 (
  popd
  echo [ERROR] Electron Windows build failed.
  goto :fail
)
popd

echo.
echo ==================================================
echo   WINDOWS PC BUILD COMPLETE!
echo   - Web assets:    dist\
echo   - Windows .exe:  electron\dist-electron\
echo ==================================================

:: 4. Auto-launch installer
echo.
echo ========================================
echo 4. IFUNGURA SETUP INSTALLER...
echo ========================================
if exist "electron\dist-electron\Izi AI Setup 1.0.1.exe" (
    start "" "electron\dist-electron\Izi AI Setup 1.0.1.exe"
)
pause
exit /b 0

:fail
echo.
echo ==================================================
echo   WINDOWS PC BUILD FAILED!
echo   Check the error above.
echo ==================================================
pause
exit /b 1
