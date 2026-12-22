@echo off
setlocal EnableExtensions
chcp 65001 >nul
REM MODE SERVER: bot Sekolah membaca/melapor langsung ke pusaka-pagerageung.com (butuh bot_antre_config.json / daftar_antre_config.json).
set "PUSAKA_MODE_SERVER=1"
set "PUSAKA_CKG_SEKOLAH_PORT=3219"
TITLE BRIDGE PENDAFTARAN CKG SEKOLAH - MODE SERVER
cd /d "%~dp0"

echo ============================================
echo  BRIDGE PENDAFTARAN CKG SEKOLAH - MODE SERVER (port 3219)
echo ============================================
echo.

set "NODE_EXE="
for /f "delims=" %%N in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%N"

if not defined NODE_EXE (
  for /d %%D in ("C:\laragon\bin\nodejs\node-v*") do (
    if exist "%%~fD\node.exe" set "NODE_EXE=%%~fD\node.exe"
  )
)

if not defined NODE_EXE (
  echo [GAGAL] Node.js tidak ditemukan.
  echo Dicari di PATH dan C:\laragon\bin\nodejs\node-v*\node.exe
  echo.
  pause
  exit /b 1
)

echo Node.js: %NODE_EXE%

rem Cari node_modules di folder ini atau beberapa parent.
set "NODE_MODULES_FOUND="
if exist "%CD%\node_modules" set "NODE_MODULES_FOUND=%CD%\node_modules"
if not defined NODE_MODULES_FOUND if exist "%CD%\..\node_modules" set "NODE_MODULES_FOUND=%CD%\..\node_modules"
if not defined NODE_MODULES_FOUND if exist "%CD%\..\..\node_modules" set "NODE_MODULES_FOUND=%CD%\..\..\node_modules"
if not defined NODE_MODULES_FOUND if exist "%CD%\..\..\..\node_modules" set "NODE_MODULES_FOUND=%CD%\..\..\..\node_modules"
if not defined NODE_MODULES_FOUND if exist "%CD%\..\..\..\..\node_modules" set "NODE_MODULES_FOUND=%CD%\..\..\..\..\node_modules"

if defined NODE_MODULES_FOUND (
  set "NODE_PATH=%NODE_MODULES_FOUND%"
  echo node_modules: %NODE_MODULES_FOUND%
)

"%NODE_EXE%" -e "require('playwright');require('dotenv');console.log('Dependency Playwright/dotenv OK')"
if errorlevel 1 (
  echo.
  echo [GAGAL] Playwright/dotenv belum terbaca dari folder bot ini.
  echo Pastikan folder BOT berada di dalam proyek CKG modular yang memiliki node_modules.
  echo.
  pause
  exit /b 1
)

echo.
echo Bridge akan aktif di: http://127.0.0.1:3219 (MODE SERVER)
echo Jalankan juga JALANKAN_POLLER_DAFTAR_DEWASA.cmd (poller).
echo JANGAN TUTUP jendela ini selama tombol SATUSEHAT dipakai.
echo.

"%NODE_EXE%" bridge_pendaftaran_sekolah.js

echo.
echo Bridge berhenti.
pause
