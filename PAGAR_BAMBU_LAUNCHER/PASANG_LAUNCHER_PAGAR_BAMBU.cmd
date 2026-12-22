@echo off
setlocal EnableExtensions
title PUSAKA - Pasang Launcher Pagar Bambu
cd /d "%~dp0"

set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS=%STARTUP%\PUSAKA_Launcher_PagarBambu.vbs"

> "%VBS%" echo Set sh = CreateObject("WScript.Shell")
>> "%VBS%" echo sh.CurrentDirectory = "%~dp0"
>> "%VBS%" echo sh.Run """%~dp0JALANKAN_LAUNCHER_PAGAR_BAMBU.cmd""", 0, False

if not exist "%VBS%" (
  echo GAGAL membuat pintasan Startup di: %STARTUP%
  pause
  exit /b 1
)

echo Terpasang: launcher akan menyala otomatis (tersembunyi) setiap Windows login.
echo Menyalakan sekarang...
wscript.exe "%VBS%"
timeout /t 4 /nobreak >nul
powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3299/health -TimeoutSec 3).Content}catch{'Launcher belum menjawab. Lihat launcher.log di folder ini.'}"
echo.
echo Selesai. Untuk MENCABUT: hapus berkas PUSAKA_Launcher_PagarBambu.vbs dari folder Startup (shell:startup).
pause
