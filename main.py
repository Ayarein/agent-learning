"""L2 应用服务层：FastAPI 入口（提供极简前端页面、SSE 流式对话、知识库上传）。"""

import asyncio
import json
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import HTMLResponse, StreamingResponse
from pydantic import BaseModel

from src.core.agent import get_chat_agent
from src.core.rag import rag_engine

BASE_DIR = Path(__file__).resolve().parent
TEMPLATE_PATH = BASE_DIR / "templates" / "index.html"
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

app = FastAPI(title="天禧本地智助 MVP", version="0.1.0")


class ChatRequest(BaseModel):
    question: str
    session_id: str = "default"
    use_rag: bool = False
    kb_id: str = "default"


@app.get("/", response_class=HTMLResponse)
async def index():
    """返回极简前端页面。"""
    return HTMLResponse(TEMPLATE_PATH.read_text(encoding="utf-8"))


@app.get("/api/health")
async def health():
    """健康检查接口。"""
    return {"status": "ok"}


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


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=False)
