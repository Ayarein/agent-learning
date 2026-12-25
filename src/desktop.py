"""L1 桌面壳：后台守护线程启动 FastAPI，主线程运行 pywebview 原生窗口。"""

import socket
import threading
import time

import uvicorn
import webview

HOST = "127.0.0.1"
PORT = 8000
URL = f"http://{HOST}:{PORT}"


def _start_server() -> None:
    """在后台线程中启动 Uvicorn 服务。"""
    config = uvicorn.Config("main:app", host=HOST, port=PORT, log_level="info")
    server = uvicorn.Server(config)
    # 关键：信号处理器只能注册在主线程，子线程里必须屏蔽
    server.install_signal_handlers = lambda: None
    server.run()


def _wait_for_server(host: str, port: int, timeout: float = 15.0) -> bool:
    """轮询探测端口是否就绪，避免固定 sleep。"""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def main() -> None:
    # 1.启动后台守护线程（窗口关闭后随主线程自动退出）
    server_thread = threading.Thread(target=_start_server, daemon=True)
    server_thread.start()

    # 2.等待后端端口就绪
    if not _wait_for_server(HOST, PORT):
        raise RuntimeError("后端服务启动超时")

    # 3.主线程创建并运行桌面窗口
    webview.create_window(
        title="联想天禧本地智助",
        url=URL,
        width=1280,
        height=820,
        min_size=(960, 640),
    )
    webview.start()


if __name__ == "__main__":
    main()