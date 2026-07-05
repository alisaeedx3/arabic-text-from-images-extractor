@echo off
rem ── Arabic OCR Studio — stop the server (Windows) ───────────────────────
cd /d "%~dp0"

rem Port: OCR_PORT from .env, overridden by an OCR_PORT env var
set "PORT=41720"
if exist .env for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
    if /i "%%a"=="OCR_PORT" set "PORT=%%b"
)
if defined OCR_PORT set "PORT=%OCR_PORT%"

set "FOUND="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":%PORT% .*LISTENING"') do (
    set "FOUND=1"
    echo Stopping Arabic OCR Studio — PID %%p on port %PORT%...
    taskkill /pid %%p /t /f >nul 2>nul
)

if defined FOUND (
    echo Server stopped.
) else (
    echo Nothing is listening on port %PORT% — server is not running.
)
