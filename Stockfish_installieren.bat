@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Bitte zuerst einmal START.bat ausfuehren.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" install.py
pause
