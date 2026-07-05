@echo off
rem ── Arabic OCR Studio — start the server (Windows) ──────────────────────
cd /d "%~dp0"

rem Pick a Python (3.10–3.13 work; 3.12 preferred)
set "PY="
py -3.12 -c "" >nul 2>nul && set "PY=py -3.12"
if not defined PY (py -3 -c "" >nul 2>nul && set "PY=py -3")
if not defined PY (python -c "" >nul 2>nul && set "PY=python")
if not defined PY (
    echo Python not found. Install Python 3.12 from https://www.python.org/downloads/
    echo ^(check "Add python.exe to PATH" in the installer^)
    pause
    goto :eof
)

if not exist .venv (
    echo First run: creating Python environment...
    %PY% -m venv .venv || goto :err
    where nvidia-smi >nul 2>nul
    if errorlevel 1 (
        echo No NVIDIA GPU detected — installing CPU-only PyTorch.
        echo The app still works, just slower; EasyOCR is the fastest model on CPU.
        .venv\Scripts\python.exe -m pip install torch torchvision || goto :err
    ) else (
        echo NVIDIA GPU detected — installing CUDA PyTorch...
        .venv\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126 || goto :err
    )
)

rem Install / refresh dependencies whenever requirements.txt changes
fc /b backend\requirements.txt .venv\installed-requirements.txt >nul 2>nul
if errorlevel 1 (
    echo Installing dependencies...
    .venv\Scripts\python.exe -m pip install -r backend\requirements.txt || goto :err
    copy /y backend\requirements.txt .venv\installed-requirements.txt >nul
)

rem Port for the banner: OCR_PORT from .env, overridden by an OCR_PORT env var
set "PORT=41720"
if exist .env for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
    if /i "%%a"=="OCR_PORT" set "PORT=%%b"
)
if defined OCR_PORT set "PORT=%OCR_PORT%"

for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '169.254*' -and $_.IPAddress -ne '127.0.0.1' -and $_.PrefixOrigin -ne 'WellKnown'} | Select-Object -First 1).IPAddress"') do set LANIP=%%i

echo.
echo  ┌─────────────────────────────────────────────────────────┐
echo  │  Arabic OCR Studio                                      │
echo  │                                                         │
echo  │  On this computer:   http://localhost:%PORT%             │
if defined LANIP echo  │  On your network:    http://%LANIP%:%PORT%
echo  │  Share on internet:  ngrok http %PORT%                   │
echo  └─────────────────────────────────────────────────────────┘
echo.
echo  Note: for network access from other devices, run
echo  allow-lan-access.bat once as administrator (firewall rule).
echo.
.venv\Scripts\python.exe -m backend
goto :eof

:err
echo Setup failed — see messages above.
pause
