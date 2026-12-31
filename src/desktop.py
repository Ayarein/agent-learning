"""L1 桌面壳：独立子进程启动 FastAPI，主线程运行 pywebview 原生窗口。"""

import atexit
import socket
import subprocess
import sys
import time
from pathlib import Path

import webview

HOST = "127.0.0.1"
PREFERRED_PORT = 8000
BASE_DIR = Path(__file__).resolve().parents[1]
LOG_DIR = BASE_DIR / "data"
LOG_PATH = LOG_DIR / "desktop.log"


def _pick_port(host: str, preferred: int = PREFERRED_PORT) -> int:
    """优先使用 8000；若被短暂占用，则由系统分配随机空闲端口。"""
    for port in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("无法分配可用本地端口")


def _resolve_python_exe() -> str:
    """优先使用同目录 python.exe 跑后端子进程（配合 CREATE_NO_WINDOW 无黑框）。"""
    exe = Path(sys.executable)
    if exe.name.lower() == "pythonw.exe":
        candidate = exe.with_name("python.exe")
        if candidate.is_file():
            return str(candidate)
    return str(exe)


def _start_backend(host: str, port: int) -> tuple[subprocess.Popen, object]:
    """以独立子进程启动 Uvicorn，彻底隔离 pywebview(.NET) 与后端的 GIL。"""
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    log_file = open(LOG_PATH, "a", encoding="utf-8")

    cmd = [
        _resolve_python_exe(),
        "-m",
        "uvicorn",
        "main:app",
        "--host",
        host,
        "--port",
        str(port),
        "--log-level",
        "info",
        "--no-use-colors",
    ]

    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(
        cmd,
        cwd=str(BASE_DIR),
        stdout=log_file,
        stderr=log_file,
        creationflags=creationflags,
    )
    return proc, log_file


def _wait_until_ready(
    proc: subprocess.Popen,
    host: str,
    port: int,
    timeout: float = 20.0,
) -> bool:
    """轮询本实例绑定的端口，同时监控子进程未提前退出。"""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            return False
        try:
            with socket.create_connection((host, port), timeout=0.3):
                return True
        except OSError:
            time.sleep(0.15)
    return False


def _stop_backend(proc: subprocess.Popen, log_file: object) -> None:
    """关窗或进程退出时优雅终止后端子进程。"""
    try:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=2.0)
    finally:
        try:
            log_file.close()  # type: ignore[union-attr]
        except Exception:
            pass


class DesktopApi:
    """暴露给前端 window.pywebview.api 的原生桌面能力。"""

    def __init__(self) -> None:
        # 必须以下划线开头：pywebview 会递归暴露 js_api 的所有公开属性给前端，
        # 若写成 self.window 会把 webview.Window(.NET 窗体) 序列化进 JS 桥导致主线程卡死
        self._window = None

    def save_markdown(self, filename: str, content: str) -> dict[str, object]:
        if self._window is None:
            return {"ok": False, "cancelled": False, "error": "桌面窗口未就绪"}

        dialog_type = (
            webview.FileDialog.SAVE
            if hasattr(webview, "FileDialog")
            else webview.SAVE_DIALOG
        )
        result = self._window.create_file_dialog(
            dialog_type,
            save_filename=filename,
            file_types=("Markdown (*.md)", "All files (*.*)"),
        )
        if not result:
            return {"ok": False, "cancelled": True}

        target_path = result[0] if isinstance(result, (list, tuple)) else str(result)
        path = Path(target_path)
        if path.suffix.lower() != ".md":
            path = path.with_suffix(".md")
        path.write_text(content, encoding="utf-8")
        return {"ok": True, "cancelled": False, "path": str(path)}

    def pick_folder(self) -> dict[str, object]:
        if self._window is None:
            return {"ok": False, "cancelled": False, "error": "桌面窗口未就绪"}

        dialog_type = (
            webview.FileDialog.FOLDER
            if hasattr(webview, "FileDialog")
            else webview.FOLDER_DIALOG
        )
        result = self._window.create_file_dialog(dialog_type)
        if not result:
            return {"ok": False, "cancelled": True, "path": ""}

        folder_path = result[0] if isinstance(result, (list, tuple)) else str(result)
        return {"ok": True, "cancelled": False, "path": str(Path(folder_path).resolve())}


def main() -> None:
    port = _pick_port(HOST)
    url = f"http://{HOST}:{port}"

    # 1. 启动独立后端子进程（不与 pywebview 主线程共享 GIL）
    proc, log_file = _start_backend(HOST, port)
    atexit.register(_stop_backend, proc, log_file)

    # 2. 等待后端端口真正就绪
    if not _wait_until_ready(proc, HOST, port):
        _stop_backend(proc, log_file)
        raise RuntimeError(f"后端服务启动失败或超时，请查看日志：{LOG_PATH}")

    # 3. 主线程运行桌面窗口，关窗后自动清理后端子进程
    webview.settings["ALLOW_DOWNLOADS"] = True
    api = DesktopApi()
    window = webview.create_window(
        title="联想天禧本地智助",
        url=url,
        width=1280,
        height=820,
        min_size=(960, 640),
        js_api=api,
    )
    api._window = window
    try:
        webview.start()
    finally:
        _stop_backend(proc, log_file)


if __name__ == "__main__":
    main()
