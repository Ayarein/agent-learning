"""L2 应用服务层：FastAPI 装配入口（路由挂载、生命周期管理、前端静态产物托管）。"""

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from src.api.health import router as health_router
from src.core.agent import get_chat_agent
from src.core.rag import rag_engine
from src.storage.db import init_db

BASE_DIR = Path(__file__).resolve().parent
TEMPLATE_PATH = BASE_DIR / "templates" / "index.html"
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)


# 1. 生命周期：服务启动时才初始化数据库，避免 import 副作用
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="天禧本地智助 MVP", version="0.1.0", lifespan=lifespan)

# 2. CORS 中间件：放行本地前端开发地址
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

# 3. 挂载模块化 API 路由（必须放在兜底路由之前）
app.include_router(health_router)


class ChatRequest(BaseModel):
    question: str
    session_id: str = "default"
    use_rag: bool = False
    kb_id: str = "default"


@app.post("/api/kb/upload")
async def upload_kb_file(
    file: UploadFile = File(...),
    kb_id: str = Form("default"),
):
    """上传文档并入库到 Chroma 向量库。"""
    save_path = UPLOAD_DIR / file.filename
    save_path.write_bytes(await file.read())
    result = await asyncio.to_thread(
        rag_engine.process_document, str(save_path), kb_id, file.filename
    )
    return result


@app.post("/api/chat")
async def chat(req: ChatRequest):
    """SSE 流式对话接口：支持普通 Agent（真流式）与知识库 RAG 两条分支。"""

    async def event_stream():
        try:
            if req.use_rag:
                # 知识库分支：先检索再生成，代码层硬透传 sources 溯源
                result = await asyncio.to_thread(
                    rag_engine.generate_with_rag, req.question, req.kb_id
                )
                answer = result.get("answer", "")
                sources = result.get("sources", [])
                for ch in answer:
                    payload = json.dumps({"content": ch}, ensure_ascii=False)
                    yield f"data: {payload}\n\n"
                    await asyncio.sleep(0.01)
                if sources:
                    src_payload = json.dumps({"sources": sources}, ensure_ascii=False)
                    yield f"data: {src_payload}\n\n"
            else:
                # 普通对话分支：Agent 真流式（按 session_id 隔离记忆）
                agent = get_chat_agent()
                config = {"configurable": {"thread_id": req.session_id}}
                async for chunk, metadata in agent.astream(
                    {"messages": [{"role": "user", "content": req.question}]},
                    config=config,
                    stream_mode="messages",
                ):
                    # 防坑 1：只放行模型节点的输出，过滤 tools 节点的 ToolMessage
                    if metadata.get("langgraph_node") != "model":
                        continue
                    # 防坑 2：过滤 qwen3 思考阶段的空 content 块
                    text = getattr(chunk, "content", "")
                    if not text:
                        continue
                    payload = json.dumps({"content": text}, ensure_ascii=False)
                    yield f"data: {payload}\n\n"
        except Exception as e:
            err_payload = json.dumps({"content": f"\n[服务异常] {e}"}, ensure_ascii=False)
            yield f"data: {err_payload}\n\n"
        finally:
            yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


# 4. 前端静态产物托管（必须写在所有 /api/* 路由之后）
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