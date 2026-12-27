"""L1 桌面壳：后台守护线程启动 FastAPI，主线程运行 pywebview 原生窗口。"""

import socket
import threading
import time
import sys
from pathlib import Path

import uvicorn
import webview

HOST = "127.0.0.1"
PREFERRED_PORT = 8000


def _pick_port(host: str, preferred: int = PREFERRED_PORT) -> int:
    """优先使用 8000；若被旧进程短暂占用，则由系统分配随机空闲端口。"""
    for port in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("无法分配可用本地端口")


def _wait_until_started(
    server: uvicorn.Server,
    thread: threading.Thread,
    timeout: float = 15.0,
) -> bool:
    """只认当前 server 实例的 started 标志，绝不误连旧进程。"""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if server.started:
            return True
        if not thread.is_alive():
            return False
        time.sleep(0.1)
    return False


class DesktopApi:
    """暴露给前端 window.pywebview.api 的原生桌面能力。"""

    def __init__(self) -> None:
        self.window = None

    def save_markdown(self, filename: str, content: str) -> dict[str, object]:
        if self.window is None:
            return {"ok": False, "cancelled": False, "error": "桌面窗口未就绪"}

        dialog_type = (
            webview.FileDialog.SAVE
            if hasattr(webview, "FileDialog")
            else webview.SAVE_DIALOG
        )
        result = self.window.create_file_dialog(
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


def main() -> None:
    if sys.stdout is None or sys.stderr is None:
        log_dir = Path(__file__).resolve().parents[1] / "data"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_file = open(log_dir / "desktop.log", "a", encoding="utf-8")
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file

    port = _pick_port(HOST)
    url = f"http://{HOST}:{port}"

    config = uvicorn.Config(
        "main:app",
        host=HOST,
        port=port,
        log_level="info",
        use_colors=False,
    )
    server = uvicorn.Server(config)
    # 关键：信号处理器只能注册在主线程，子线程里必须屏蔽
    server.install_signal_handlers = lambda: None

    # 1.启动后台守护线程
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    # 2.等待当前实例真正就绪
    if not _wait_until_started(server, server_thread):
        raise RuntimeError("后端服务启动失败或超时")

    # 3.主线程运行桌面窗口，关窗后主动优雅停服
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
    api.window = window
    try:
        webview.start()
    finally:
        server.should_exit = True
        server_thread.join(timeout=3.0)


if __name__ == "__main__":
    main()