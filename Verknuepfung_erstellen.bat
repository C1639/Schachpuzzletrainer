@echo off
rem Legt auf dem Desktop die Verknuepfung "Puzzletrainer" mit Symbol an.
rem Startet START.bat aus diesem Ordner.
setlocal
cd /d "%~dp0"
set "TARGET=%~dp0START.bat"
if not exist "%TARGET%" set "TARGET=%~dp0start.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Puzzletrainer.lnk')); $s.TargetPath='%TARGET%'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%~dp0puzzletrainer.ico,0'; $s.Description='Puzzletrainer starten'; $s.Save()" >nul 2>&1
if errorlevel 1 (
  echo   Verknuepfung konnte nicht angelegt werden - START.bat geht trotzdem.
) else (
  echo   Desktop-Verknuepfung "Puzzletrainer" angelegt.
)
if /i not "%~1"=="quiet" pause
