@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PUSAKA - Launcher Pagar Bambu
cd /d "%~dp0"

set "NODEEXE="
if exist "C:\laragon\bin\nodejs\node-v22\node.exe" set "NODEEXE=C:\laragon\bin\nodejs\node-v22\node.exe"
if not defined NODEEXE for /d %%D in ("C:\laragon\bin\nodejs\node-v*") do if not defined NODEEXE if exist "%%~fD\node.exe" set "NODEEXE=%%~fD\node.exe"
if not defined NODEEXE for /f "delims=" %%N in ('where node.exe 2^>nul') do if not defined NODEEXE set "NODEEXE=%%N"
if not defined NODEEXE if exist "C:\Users\Lenovo\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "NODEEXE=C:\Users\Lenovo\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODEEXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODEEXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODEEXE (
  echo ERROR: Node.js tidak ditemukan.
  pause
  exit /b 1
)

echo Launcher Pagar Bambu - jangan ditutup. Poller antrean dijaga otomatis dari sini.
echo Node: %NODEEXE%
"%NODEEXE%" pb_launcher.mjs
echo.
echo Launcher berhenti. Periksa pesan di atas / launcher.log
pause
