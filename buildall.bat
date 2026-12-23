@echo off
setlocal EnableExtensions

if "%~1"=="--apk" goto DO_APK
if "%~1"=="--pc" goto DO_PC

title Izi AI - Master Builder (APK + PC)
cd /d "C:\KEVIN AI PRO"
if errorlevel 1 goto FAIL

echo [1/3] Kuvana code nshya kuri GitHub...
git merge --abort >nul 2>&1
git fetch origin
git reset --hard origin/main
if errorlevel 1 goto FAIL

echo [2/3] Kubaka Web Assets (dist)...
call npm run build
if errorlevel 1 goto FAIL

echo [3/3] Gushyira Web Assets muri Android...
call npx cap copy android
if errorlevel 1 goto FAIL

echo Gufungura CMD 2 icyarimwe (APK + PC)...
start "Izi AI - Android APK" cmd /k call "%~f0" --apk
start "Izi AI - Windows PC" cmd /k call "%~f0" --pc
exit /b 0

:DO_APK
title Izi AI - Android APK
cd /d "C:\KEVIN AI PRO\android"
if errorlevel 1 goto FAIL
set "JAVA_HOME=C:\Users\HP\.jdks\jbr-21.0.11"
set "PATH=%JAVA_HOME%\bin;%PATH%"
call gradlew.bat --stop
call gradlew.bat assembleDebug --no-daemon
if errorlevel 1 goto FAIL
C:\platform-tools\adb.exe install -r "app\build\outputs\apk\debug\app-debug.apk"
echo.
echo === ANDROID APK YARANGIYE! ===
pause
exit /b 0

:DO_PC
title Izi AI - Windows PC
cd /d "C:\KEVIN AI PRO\electron"
if errorlevel 1 goto FAIL
call npm run build:win
if errorlevel 1 goto FAIL
cd /d "C:\KEVIN AI PRO"
for /f "delims=" %%F in ('dir /b /o-d "electron\dist-electron\*Setup*.exe"') do (
    start "" "electron\dist-electron\%%F"
    goto DONE_PC
)
:DONE_PC
echo.
echo === WINDOWS PC (.EXE) YARANGIYE! ===
pause
exit /b 0

:FAIL
echo.
echo BUILD FAILED! Reba ikosa hejuru.
pause
exit /b 1
