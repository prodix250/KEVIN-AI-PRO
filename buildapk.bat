@echo off
cd /d "C:\KEVIN AI PRO"
if errorlevel 1 (
    echo [ERROR] Could not open directory: C:\KEVIN AI PRO
    goto FAIL
)

echo ==================================================
echo   Izi AI - Android APK Build and Install
echo ==================================================
echo.

echo [1/6] Syncing repository with origin/main...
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
echo [2/6] Setting JAVA_HOME to JDK 21...
set "JAVA_HOME=C:\Users\HP\.jdks\jbr-21.0.11"
set "PATH=%JAVA_HOME%\bin;%PATH%"

echo.
echo [3/6] Building web assets...
call npm run build
if errorlevel 1 (
    echo [ERROR] npm run build failed.
    goto FAIL
)

echo.
echo [4/6] Copying web assets to Capacitor Android...
call npx cap copy android
if errorlevel 1 (
    echo [ERROR] npx cap copy android failed.
    goto FAIL
)

echo.
echo [5/6] Building Android debug APK...
cd /d "C:\KEVIN AI PRO\android"
if errorlevel 1 (
    echo [ERROR] Could not open directory: C:\KEVIN AI PRO\android
    goto FAIL
)
call gradlew.bat --stop
call gradlew.bat assembleDebug --no-daemon
if errorlevel 1 (
    echo [ERROR] gradlew.bat assembleDebug failed.
    goto FAIL
)

echo.
echo [6/6] Installing APK via ADB...
"C:\platform-tools\adb.exe" install -r "app\build\outputs\apk\debug\app-debug.apk"
if errorlevel 1 (
    echo [ERROR] ADB install failed. Make sure your phone is connected and authorized.
    goto FAIL
)

echo.
echo ==================================================
echo   ANDROID APK BUILD AND INSTALL COMPLETE!
echo ==================================================
pause
exit /b 0

:FAIL
echo.
echo ==================================================
echo   ANDROID APK BUILD FAILED!
echo   Check the error message above.
echo ==================================================
pause
exit /b 1
