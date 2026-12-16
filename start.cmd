@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if exist "runtime\node.exe" (
  "runtime\node.exe" --disable-warning=ExperimentalWarning start.mjs %*
) else (
  node --disable-warning=ExperimentalWarning start.mjs %*
)
if errorlevel 1 pause


