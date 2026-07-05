@echo off
rem ── Run this ONCE as administrator to let other devices on your network
rem    (phones, laptops) reach Arabic OCR Studio on port 41720. ────────────
net session >nul 2>&1
if errorlevel 1 (
    echo This script must be run as administrator.
    echo Right-click allow-lan-access.bat and choose "Run as administrator".
    pause
    exit /b 1
)
netsh advfirewall firewall delete rule name="Arabic OCR Studio (TCP 41720)" >nul 2>&1
netsh advfirewall firewall add rule name="Arabic OCR Studio (TCP 41720)" dir=in action=allow protocol=TCP localport=41720
echo.
echo Done. Other devices on this network can now open the app at the
echo "On your network" address shown when you run start.bat.
pause
