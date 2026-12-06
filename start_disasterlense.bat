@echo off
REM DisasterLense AI - start backend (port 8000) and frontend (port 5173) in their own windows.
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Could not find .venv\Scripts\python.exe in %CD%
  echo Create it with:  python -m venv .venv  and  .venv\Scripts\pip install -r requirements.txt
  pause
  exit /b 1
)

echo Checking that Python can save files...
".venv\Scripts\python.exe" -c "import pathlib,tempfile; p=pathlib.Path('cache/live'); p.mkdir(parents=True, exist_ok=True); (p/'write_test.txt').write_text('ok'); print('  project cache folder: OK'); print('  temp folder:', tempfile.gettempdir())" > start_check.log 2>&1
type start_check.log

start "DisasterLense backend" cmd /k ".venv\Scripts\python.exe -m uvicorn backend.main:app --port 8000"
start "DisasterLense frontend" cmd /k "cd frontend && npm run dev"

echo.
echo Backend:  http://localhost:8000/docs
echo Frontend: http://localhost:5173  (opening in a few seconds)
timeout /t 8 /nobreak > nul
start "" http://localhost:5173
