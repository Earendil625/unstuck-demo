@echo off
setlocal
cd /d "%~dp0"

echo.
echo   Unstuck demo, local server
echo   ---------------------------------------------
echo   Browser will open http://localhost:8000
echo   Close this window to stop the server.
echo.

set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"

if not defined PY (
  echo   [!] Python was not found on this machine.
  echo.
  echo       1. Install it from https://www.python.org/downloads/
  echo       2. On the first setup screen, tick "Add python.exe to PATH".
  echo       3. Run this file again.
  echo.
  echo   You can still open index.html directly to look at the page,
  echo   but the model call falls back to the preset breakdown.
  echo.
  pause
  exit /b 1
)

start "" http://localhost:8000
%PY% server.py --port 8000

echo.
echo   Server stopped.
pause
