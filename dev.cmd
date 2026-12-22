@echo off
setlocal
rem Resolve the repository from this file, not from the caller's working directory.
set "DEV_ROOT=%~dp0"
if not exist "%DEV_ROOT%scripts\dev.mjs" (
  echo [dev] Missing scripts\dev.mjs. Keep dev.cmd at the repository root. 1>&2
  exit /b 1
)
where node.exe >nul 2>nul
if not errorlevel 1 (
  node.exe "%DEV_ROOT%scripts\dev.mjs" %*
) else (
  set "DEV_LOCAL_NODE=%DEV_ROOT%bytecubpdf\node_modules\.bin\node.cmd"
  if exist "%DEV_LOCAL_NODE%" (
    call "%DEV_LOCAL_NODE%" "%DEV_ROOT%scripts\dev.mjs" %*
  ) else (
    echo [dev] Node.js not found. Install Node.js 20+ and reopen the terminal. 1>&2
    exit /b 1
  )
)
exit /b %errorlevel%
