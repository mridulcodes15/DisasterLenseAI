@echo off
REM Rebuild .venv from the normal Python 3.11 install (the old one came from Codex's
REM sandboxed Python, which runs at Low integrity and cannot save files).
cd /d "%~dp0"
set PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe
set LOG=setup_venv_output.txt
echo Setup started %DATE% %TIME% > %LOG%

if not exist "%PY%" (
  echo Python 3.11 not found at %PY% >> %LOG%
  type %LOG%
  pause
  exit /b 1
)

if exist ".venv-new" rmdir /s /q ".venv-new"
echo [1/4] Creating new virtual environment... >> %LOG%
"%PY%" -m venv .venv-new >> %LOG% 2>&1 || goto :fail

echo [2/4] Installing packages (several minutes)... >> %LOG%
REM Record the exact versions in the old environment (it can't write files, but cmd can).
if exist ".venv\Scripts\python.exe" ".venv\Scripts\python.exe" -c "import importlib.metadata as m; print('\n'.join(sorted({d.metadata['Name'] + '==' + d.version for d in m.distributions() if d.metadata['Name'] and d.metadata['Name'].lower() not in ('pip','setuptools','wheel')})))" > old_env_packages.txt 2>nul
".venv-new\Scripts\python.exe" -m pip install --disable-pip-version-check -q --upgrade pip >> %LOG% 2>&1
set INSTALLED=0
if exist old_env_packages.txt (
  echo   installing the same versions as the old environment... >> %LOG%
  ".venv-new\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r old_env_packages.txt >> %LOG% 2>&1 && set INSTALLED=1
)
if "%INSTALLED%"=="0" (
  echo   installing from requirements.txt... >> %LOG%
  ".venv-new\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt >> %LOG% 2>&1 || goto :fail
)
".venv-new\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt >> %LOG% 2>&1
".venv-new\Scripts\python.exe" -m pip install --disable-pip-version-check -q httpx >> %LOG% 2>&1

echo [3/4] Checking it can save files and import everything... >> %LOG%
".venv-new\Scripts\python.exe" -c "import pathlib; p=pathlib.Path('cache/live/_dl_write_test.txt'); p.parent.mkdir(parents=True, exist_ok=True); p.write_text('ok'); p.unlink(); import fastapi, geopandas, rasterio, networkx, uvicorn; print('  write test OK, imports OK')" >> %LOG% 2>&1 || goto :fail

echo [4/4] Swapping environments... >> %LOG%
if exist ".venv-codex-old" (
  echo   .venv-codex-old already exists; keeping it >> %LOG%
) else (
  if exist ".venv" ren ".venv" ".venv-codex-old" >> %LOG% 2>&1
)
if exist ".venv" (
  echo   Could not rename the old .venv - close any terminal or server using it, then run this again. >> %LOG%
  echo   The new environment is ready in .venv-new >> %LOG%
  goto :end
)
ren ".venv-new" ".venv" >> %LOG% 2>&1 || goto :fail
echo DONE: .venv now uses %PY% >> %LOG%
goto :end

:fail
echo FAILED - see messages above >> %LOG%
:end
echo Setup finished %DATE% %TIME% >> %LOG%
type %LOG%
