@echo off
rem Double-click to install the Email Studio on Windows (no administrator rights needed).
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if errorlevel 1 pause
