@echo off
REM Stop whatever is serving port 8000 and start the DisasterLense backend again.
cd /d "%~dp0"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8000 " ^| findstr LISTENING') do taskkill /PID %%p /F > nul 2>&1
timeout /t 2 /nobreak > nul
start "DisasterLense backend" cmd /k ".venv\Scripts\python.exe -m uvicorn backend.main:app --port 8000"
