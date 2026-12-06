@echo off
REM DisasterLense AI - satellite flood-mapping check on real Sentinel-1 data.
cd /d "%~dp0"
echo Running satellite flood check (takes a few minutes)...
".venv\Scripts\python.exe" -m src.live.flood_check %* > flood_check_output.txt 2>&1
type flood_check_output.txt
echo.
echo Output saved to flood_check_output.txt
pause
