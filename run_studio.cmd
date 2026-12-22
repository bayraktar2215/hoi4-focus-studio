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

:loop
echo [%date% %time%] Focus Studio baslatiliyor...
%PY% server.py %*
if %errorlevel%==2 (
  pause
  exit /b 2
)
echo.
echo [%date% %time%] Sunucu durdu (cikis kodu: %errorlevel%). 3 saniye sonra yeniden baslatilacak...
timeout /t 3 /nobreak >nul
goto loop
