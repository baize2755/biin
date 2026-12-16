@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if exist "runtime\node.exe" (
  "runtime\node.exe" --disable-warning=ExperimentalWarning tools\safecopy.mjs restore
) else (
  node --disable-warning=ExperimentalWarning tools\safecopy.mjs restore
)
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%


