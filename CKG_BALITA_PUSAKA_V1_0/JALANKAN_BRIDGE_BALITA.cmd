@echo off
setlocal EnableExtensions
chcp 65001 >nul
TITLE BRIDGE PELAYANAN BALITA
cd /d "%~dp0"
echo BRIDGE PELAYANAN BALITA - jangan ditutup selama bot dipakai.
node bridge_balita.js
echo.
echo Bridge berhenti.
pause
