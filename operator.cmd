@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if exist "runtime\node.exe" (
 "runtime\node.exe" --disable-warning=ExperimentalWarning network\operate.mjs %*
) else (
 node network\operate.mjs %*
)
if errorlevel 1 pause

