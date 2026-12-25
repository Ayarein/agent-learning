@echo off
cd /d "%~dp0"

set "CONDA_ENV=D:\Develop\anaconda3\envs\agent"
set "PYTHON_EXE=%CONDA_ENV%\python.exe"
set "PYTHONW_EXE=%CONDA_ENV%\pythonw.exe"
set "PATH=%CONDA_ENV%;%CONDA_ENV%\Library\bin;%CONDA_ENV%\Scripts;%PATH%"

if not exist "%PYTHON_EXE%" (
    echo [ERROR] Python not found: %PYTHON_EXE%
    pause
    exit /b 1
)

"%PYTHON_EXE%" -c "import socket; s=socket.socket(); s.settimeout(1); exit(0 if s.connect_ex(('127.0.0.1', 11434))==0 else 1)"
if errorlevel 1 (
    where ollama >nul 2>&1
    if not errorlevel 1 (
        start "" /b ollama serve >nul 2>&1
        timeout /t 2 /nobreak >nul
    )
)

if exist "%PYTHONW_EXE%" (
    start "" /D "%~dp0" "%PYTHONW_EXE%" -m src.desktop
) else (
    "%PYTHON_EXE%" -m src.desktop
)
