"""L2 应用服务层：FastAPI 装配入口（路由挂载、生命周期管理、前端静态产物托管）。"""

from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from src.api.chat import router as chat_router
from src.api.health import router as health_router
from src.api.kb import router as kb_router
from src.api.settings import router as settings_router
from src.api.creation import router as creation_router
from src.api.device import router as device_router
from src.api.meeting import router as meeting_router
from src.api.notes import router as notes_router
from src.api.projects import router as projects_router
from src.api.web import router as web_router
from src.storage.db import init_db


BASE_DIR = Path(__file__).resolve().parent
TEMPLATE_PATH = BASE_DIR / "templates" / "index.html"
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"


# 1.生命周期：服务启动时才初始化数据库，避免 import 副作用
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="天禧本地智助 MVP", version="0.1.0", lifespan=lifespan)

# 2.CORS 中间件：放行本地前端开发地址
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 3.挂载模块化 API 路由（必须放在兜底路由之前）
app.include_router(health_router)
app.include_router(chat_router)
app.include_router(kb_router)
app.include_router(settings_router)
app.include_router(creation_router)
app.include_router(device_router)
app.include_router(meeting_router)
app.include_router(notes_router)
app.include_router(projects_router)
app.include_router(web_router)


# 4.前端静态产物托管（必须写在所有 /api/* 路由之后）
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    """SPA 兜底路由：优先返回前端静态文件，未构建时降级到极简 HTML。"""
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not Found")

    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file():
        dist_root = FRONTEND_DIST.resolve()
        if full_path:
            target = (FRONTEND_DIST / full_path).resolve()
            if target.is_relative_to(dist_root) and target.is_file():
                return FileResponse(target)
        return FileResponse(index_file)

    return HTMLResponse(TEMPLATE_PATH.read_text(encoding="utf-8"))


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=False)