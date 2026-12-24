@echo off
rem Starts Focus Studio, restarts it if it stops and lets it update itself. Close this window to stop it.
rem Extra arguments go to server.py, for example: run_studio.cmd --port 9000
setlocal
cd /d "%~dp0"
title Focus Studio

set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY for /d %%D in ("%LocalAppData%\Programs\Python\Python3*") do if exist "%%D\python.exe" set PY="%%D\python.exe"
if not defined PY set "PY=python"

rem All in one line: an update may replace this file while it runs, and Windows reads it line by line.
%PY% launch.py --open %* & if errorlevel 1 (pause & exit /b 2) else exit /b 0
