@echo off
setlocal enabledelayedexpansion

echo ==================================================
echo   Izi AI - Unified Web, Android APK & Windows EXE
echo ==================================================
echo.

echo [1/6] Pulling latest updates from GitHub...
if exist ".git" (
  git pull
  if errorlevel 1 (
    echo [ERROR] git pull failed. Please resolve any Git issues and try again.
    exit /b 1
  )
) else (
  echo [INFO] No .git directory found. Skipping git pull.
)

echo.
echo [2/6] Installing root dependencies (if needed)...
if not exist "node_modules" (
  call npm install
  if errorlevel 1 (
    echo [ERROR] Root npm install failed.
    exit /b 1
  )
)

echo.
echo [3/6] Cleaning stale outputs & building Vite web assets (dist/)...
taskkill /F /IM "Izi AI.exe" >nul 2>nul
if exist "dist" rmdir /s /q "dist"
if exist "electron\dist" rmdir /s /q "electron\dist"
if exist "electron\dist-electron" rmdir /s /q "electron\dist-electron"
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed.
  exit /b 1
)

echo.
echo [4/6] Syncing web build to Capacitor Android...
call npx cap sync android
if errorlevel 1 (
  echo [ERROR] Capacitor Android sync failed.
  exit /b 1
)

echo.
echo [5/6] Building Android APK and installing via ADB...
pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  echo [ERROR] Android Gradle APK build failed.
  exit /b 1
)
popd

set "APK_PATH=android\app\build\outputs\apk\debug\app-debug.apk"
where adb >nul 2>nul
if errorlevel 1 (
  echo [INFO] ADB not found in PATH. APK built at: %APK_PATH%
) else (
  adb get-state 1>nul 2>nul
  if errorlevel 1 (
    echo [INFO] No Android device connected over ADB. APK built at: %APK_PATH%
  ) else (
    echo Installing %APK_PATH% onto connected Android device...
    adb install -r "%APK_PATH%"
    if errorlevel 1 (
      echo [WARN] ADB install failed. You can manually install: %APK_PATH%
    ) else (
      echo [OK] Android APK installed successfully!
    )
  )
)

echo.
echo [6/6] Installing Electron dependencies and building Windows .exe installer...
pushd electron
if exist "dist" rmdir /s /q "dist"
if exist "dist-electron" rmdir /s /q "dist-electron"
call npm install
if errorlevel 1 (
  popd
  echo [ERROR] electron npm install failed.
  exit /b 1
)

call npx electron-builder --win --clean
if errorlevel 1 (
  popd
  echo [ERROR] Electron Windows build failed.
  exit /b 1
)
popd

echo.
echo ==================================================
echo   BUILD COMPLETE!
echo   - Web assets:     dist\
echo   - Android APK:    android\app\build\outputs\apk\debug\app-debug.apk
echo   - Windows .exe:   electron\dist-electron\
echo ==================================================
pause
