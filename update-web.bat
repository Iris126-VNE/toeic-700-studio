@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   TOEIC 700 Studio — Tu dong cap nhat len GitHub Pages
echo ============================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\deploy-github.ps1"
if errorlevel 1 (
    echo.
    echo [ERROR] Qua trinh cap nhat web da dung do loi (ma %ERRORLEVEL%).
    echo Vui long xem thong bao loi phia tren.
    pause
    exit /b %ERRORLEVEL%
)

echo.
pause
