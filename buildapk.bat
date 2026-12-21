@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ==================================================
echo   Izi AI - Android APK Build and Install
echo ==================================================
echo.

echo [1/5] Pulling latest updates from GitHub (origin main)...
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
echo [2/5] Installing root dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] Root npm install failed.
  goto :fail
)

echo.
echo [3/5] Building Vite web assets (dist)...
if exist "dist" rmdir /s /q "dist"
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed.
  goto :fail
)

echo.
echo [4/5] Copying web build to Capacitor Android...
call npx cap copy android
if errorlevel 1 (
  echo [ERROR] npx cap copy android failed.
  goto :fail
)

echo.
echo [5/5] Building Android APK and installing via ADB...
if not exist "android\gradlew.bat" (
  echo [ERROR] android\gradlew.bat not found.
  goto :fail
)
pushd "android"
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  echo [ERROR] Android Gradle APK build failed.
  goto :fail
)
popd

set "APK_PATH=android\app\build\outputs\apk\debug\app-debug.apk"
if not exist "%APK_PATH%" (
  echo [ERROR] APK not found at: %APK_PATH%
  goto :fail
)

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
echo ==================================================
echo   ANDROID APK BUILD COMPLETE!
echo   - Web assets:  dist\
echo   - Android APK: %APK_PATH%
echo ==================================================
pause
exit /b 0

:fail
echo.
echo ==================================================
echo   ANDROID APK BUILD FAILED!
echo   Check the error above.
echo ==================================================
pause
exit /b 1
