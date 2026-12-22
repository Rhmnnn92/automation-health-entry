@echo off
setlocal EnableExtensions
chcp 65001 >nul
TITLE BRIDGE PELAYANAN SEKOLAH
cd /d "%~dp0"
echo BRIDGE PELAYANAN SEKOLAH - jangan ditutup selama bot dipakai.
node bridge_sekolah_semua.js
echo.
echo Bridge berhenti.
pause
