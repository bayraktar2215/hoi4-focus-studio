@echo off
rem Starts Focus Studio and restarts it if it stops. Close this window to stop it.
rem Extra arguments go to server.py, for example: run_studio.cmd --port 9000
setlocal
cd /d "%~dp0"
title Focus Studio

set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY for /d %%D in ("%LocalAppData%\Programs\Python\Python3*") do if exist "%%D\python.exe" set PY="%%D\python.exe"
if not defined PY set "PY=python"

:first
%PY% server.py --open %*
goto stopped

:loop
%PY% server.py %*

:stopped
if %errorlevel%==2 (
  pause
  exit /b 2
)
echo.
echo [%date% %time%] Server stopped (%errorlevel%), restarting in 3 seconds / Sunucu durdu, 3 saniye sonra yeniden baslayacak...
timeout /t 3 /nobreak >nul
goto loop
