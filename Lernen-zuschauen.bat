@echo off
rem Startet das Training und oeffnet das kleine Fenster zum Zusehen (scripts/schule/zuschauen.mjs)
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt. Bitte von https://nodejs.org installieren. & pause & exit /b 1)
set "wahl="
set /p "wahl=Enter = der Bot lernt weiter,  n = Probe-Bot faengt bei null an: "
if /i "%wahl%"=="n" (node --no-warnings scripts/schule/zuschauen.mjs --neu) else (node --no-warnings scripts/schule/zuschauen.mjs)
pause
