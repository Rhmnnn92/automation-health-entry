@echo off
setlocal EnableExtensions
chcp 65001 >nul
set "PUSAKA_MODE_SERVER=1"\r\nTITLE BRIDGE PENDAFTARAN DEWASA
cd /d "%~dp0"
echo BRIDGE PENDAFTARAN DEWASA - jangan ditutup selama bot dipakai.
node bridge_pendaftaran_dewasa.js
echo.
echo Bridge berhenti.
pause
