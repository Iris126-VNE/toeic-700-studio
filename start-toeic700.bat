@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not defined PORT set PORT=5173

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Khong tim thay Node.js trong PATH. Vui long cai dat Node.js truoc.
    pause
    exit /b 1
)

echo Dang khoi dong TOEIC 700 Studio tren cong %PORT%...
echo Mo trinh duyet tai http://localhost:%PORT%
start "" /b cmd /c "ping -n 2 127.0.0.1 >nul & start "" "http://localhost:%PORT%""
node server.mjs

if errorlevel 1 (
    echo.
    echo [ERROR] Server da dung voi ma loi %ERRORLEVEL%.
    pause
)
