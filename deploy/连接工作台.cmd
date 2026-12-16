@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0connect-windows.ps1"
if errorlevel 1 pause
endlocal
