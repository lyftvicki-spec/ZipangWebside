@echo off
title Zipangu 日盤古紙木藝創「守護神」網站伺服器
cd /d "%~dp0"
echo ============================================
echo   Zipangu 日盤古紙木藝創 網頁伺服器啟動中...
echo ============================================
echo.
start "Zipangu-WebServer" cmd /c "npm start"
timeout /t 3 /nobreak >nul
start "" http://localhost:3000/
echo 伺服器已啟動，商店頁面已開啟。
echo 管理後台請用瀏覽器前往 http://localhost:3000/admin
echo.
pause
