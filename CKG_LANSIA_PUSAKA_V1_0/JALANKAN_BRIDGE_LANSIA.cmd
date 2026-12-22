@echo off
setlocal EnableExtensions
chcp 65001 >nul
TITLE BRIDGE PELAYANAN LANSIA
cd /d "%~dp0"
echo BRIDGE PELAYANAN LANSIA - jangan ditutup selama bot dipakai.
node bridge_lansia.js
echo.
echo Bridge berhenti.
pause
