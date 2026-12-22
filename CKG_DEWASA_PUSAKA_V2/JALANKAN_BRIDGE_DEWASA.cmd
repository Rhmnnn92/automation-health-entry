@echo off
setlocal EnableExtensions
chcp 65001 >nul
TITLE BRIDGE PELAYANAN DEWASA
cd /d "%~dp0"
echo BRIDGE PELAYANAN DEWASA - jangan ditutup selama bot dipakai.
node bridge_dewasa.js
echo.
echo Bridge berhenti.
pause
