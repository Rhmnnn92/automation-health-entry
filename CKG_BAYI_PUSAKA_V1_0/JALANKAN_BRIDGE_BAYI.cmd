@echo off
setlocal EnableExtensions
chcp 65001 >nul
TITLE BRIDGE PELAYANAN BAYI
cd /d "%~dp0"
echo BRIDGE PELAYANAN BAYI - jangan ditutup selama bot dipakai.
node bridge_bayi.js
echo.
echo Bridge berhenti.
pause
