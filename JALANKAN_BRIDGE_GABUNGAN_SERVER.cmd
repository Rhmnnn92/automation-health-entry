@echo off
REM ============================================================
REM JALANKAN_BRIDGE_GABUNGAN_SERVER.cmd
REM Bridge CKG Gabungan untuk MODE SERVER (hosting).
REM Bot Sekolah membaca/melapor langsung ke pusaka-pagerageung.com.
REM Taruh sejajar dengan bridge_pendaftaran_gabungan.js.
REM Biarkan jendela ini terbuka, bersama JALANKAN_POLLER_DAFTAR_DEWASA.cmd.
REM ============================================================
cd /d "%~dp0"
set "PATH=C:\laragon\bin\nodejs\node-v22;%PATH%"
set "PUSAKA_MODE_SERVER=1"

echo ============================================================
echo  BRIDGE CKG GABUNGAN - MODE SERVER (port 3214)
echo ============================================================
echo.
node bridge_pendaftaran_gabungan.js

echo.
echo Bridge berhenti. Tekan tombol apa saja untuk menutup.
pause >nul
