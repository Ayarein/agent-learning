@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "PYTHON_EXE=D:\Develop\anaconda3\envs\agent\python.exe"
set "PYTHONW_EXE=D:\Develop\anaconda3\envs\agent\pythonw.exe"

if not exist "%PYTHON_EXE%" (
    echo [错误] 未找到虚拟环境 Python: %PYTHON_EXE%
    pause
    exit /b 1
)

rem 1. 检测本地 Ollama (11434)，未运行则尝试后台拉起
"%PYTHON_EXE%" -c "import socket; s=socket.socket(); s.settimeout(1); exit(0 if s.connect_ex(('127.0.0.1', 11434))==0 else 1)"
if errorlevel 1 (
    start "" /b ollama serve >nul 2>&1
    timeout /t 2 /nobreak >nul
)

rem 2. 优先用 pythonw 无黑框启动独立桌面窗口
if exist "%PYTHONW_EXE%" (
    start "" "%PYTHONW_EXE%" -m src.desktop
) else (
    "%PYTHON_EXE%" -m src.desktop
)
