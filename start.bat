@echo off
rem ── Arabic OCR Studio — start the server ────────────────────────────────
cd /d "%~dp0"

if not exist .venv (
    echo First run: creating Python environment + installing dependencies...
    py -3.12 -m venv .venv || goto :err
    .venv\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126 || goto :err
    .venv\Scripts\python.exe -m pip install -r backend\requirements.txt || goto :err
)

set PORT=41720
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
.venv\Scripts\python.exe -m uvicorn backend.app:app --host 0.0.0.0 --port %PORT%
goto :eof

:err
echo Setup failed — see messages above.
pause
