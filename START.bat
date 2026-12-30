@echo off
setlocal
cd /d "%~dp0"
title Puzzletrainer
echo.
echo   Puzzletrainer
echo   =============
echo.

if exist ".venv\Scripts\python.exe" goto :venv_ok

set "PY="
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>&1 && set "PY=py -3"
if not defined PY python -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>&1 && set "PY=python"
if defined PY goto :make_venv

echo   Python wurde nicht gefunden (gebraucht wird 3.8 oder neuer).
where winget >nul 2>&1
if errorlevel 1 goto :no_winget
choice /C JN /M "  Python jetzt automatisch installieren (winget)"
if errorlevel 2 goto :no_winget
winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
echo.
echo   Fertig. Bitte dieses Fenster schliessen und START.bat noch einmal starten.
pause
exit /b 0
:no_winget
echo   Bitte Python von https://www.python.org/downloads/ installieren
echo   und dabei "Add python.exe to PATH" anhaken. Danach START.bat erneut starten.
pause
exit /b 1

:make_venv
echo   Ersteinrichtung (einmalig, 1-3 Minuten) ...
%PY% -m venv .venv
if errorlevel 1 goto :fail

:venv_ok
if exist ".venv\.ok" goto :deps_ok
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt zstandard requests
if errorlevel 1 goto :fail
echo ok> ".venv\.ok"

:deps_ok
if exist ".venv\.lnk" goto :lnk_ok
call "%~dp0Verknuepfung_erstellen.bat" quiet
echo ok> ".venv\.lnk"
:lnk_ok
if exist "puzzles.db" goto :run
if exist "trainer.db" goto :run
echo   Start-Puzzles werden eingelesen ...
".venv\Scripts\python.exe" -c "import sqlite3; sqlite3.connect('puzzles.db').close()"
".venv\Scripts\python.exe" tools\import_tool.py csv starter_puzzles.csv
if errorlevel 1 goto :fail

:run
echo.
echo   Laeuft auf http://127.0.0.1:8000  -  der Browser oeffnet sich gleich.
echo   Zum Beenden dieses Fenster schliessen.
echo.
start "" /b ".venv\Scripts\python.exe" tools\open_when_ready.py
".venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000
echo.
echo   Server beendet. (Laeuft schon ein anderer Puzzletrainer? Dann den zuerst schliessen.)
pause
exit /b 0

:fail
echo.
echo   Da ist etwas schiefgegangen. Die Meldung oben hilft bei der Suche;
echo   Fehler bitte mit Bildschirmfoto als Issue im Repository melden.
pause
exit /b 1
