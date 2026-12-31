"""L2 应用服务层：会话管理与 SSE 流式对话编排。"""

import json
import time
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from src.core.agent import stream_agent_events
from src.core.rag import rag_engine
from src.storage import kb_repo, session_repo
from src.storage.settings_repo import get_settings

router = APIRouter(prefix="/api", tags=["chat"])


class SessionCreateRequest(BaseModel):
    title: str = "新对话"
    kb_id: str | None = None


class SessionUpdateRequest(BaseModel):
    title: str | None = None
    pinned: bool | None = None
    kb_id: str | None = None


class ChatRequest(BaseModel):
    session_id: str
    question: str
    kb_id: str | None = None
    selected_sources: list[dict[str, Any]] | None = None


def _sse(payload: dict[str, Any]) -> str:
    """将事件字典格式化为标准 SSE 数据帧。"""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.get("/sessions")
async def list_sessions(keyword: str | None = Query(default=None)) -> dict[str, Any]:
    return {"sessions": session_repo.list_sessions(keyword=keyword)}


@router.post("/sessions")
async def create_session(body: SessionCreateRequest) -> dict[str, Any]:
    return session_repo.create_session(title=body.title, kb_id=body.kb_id)


@router.patch("/sessions/{session_id}")
async def update_session(session_id: str, body: SessionUpdateRequest) -> dict[str, Any]:
    # 用 model_fields_set 区分“未传 kb_id”与“显式传 kb_id=null 清空”
    kb_id: Any = (
        body.kb_id if "kb_id" in body.model_fields_set else session_repo._UNSET
    )
    updated = session_repo.update_session(
        session_id=session_id,
        title=body.title,
        pinned=body.pinned,
        kb_id=kb_id,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    return updated


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str) -> dict[str, bool]:
    deleted = session_repo.delete_session(session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="会话不存在")
    return {"ok": True}


@router.get("/sessions/{session_id}/messages")
async def list_messages(session_id: str) -> dict[str, Any]:
    if session_repo.get_session(session_id) is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    return {"messages": session_repo.list_messages(session_id)}


@router.post("/chat")
async def chat(body: ChatRequest):
    question = body.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="问题不能为空")

    session = session_repo.get_session(body.session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="会话不存在")

    # 校验本次生效的知识库（请求显式传值优先，否则沿用会话默认绑定）
    effective_kb_id = (
        body.kb_id if "kb_id" in body.model_fields_set else session["kb_id"]
    )
    if effective_kb_id is not None and kb_repo.get_kb(effective_kb_id) is None:
        raise HTTPException(status_code=404, detail="知识库不存在")

    # 1.先落库用户消息（确保异常不丢提问，且后续拉历史自动包含本轮）
    session_repo.add_message(
        session_id=body.session_id,
        role="user",
        content=question,
    )

    # 2.若仍为默认标题，顺手用问题前20字自动命名
    if session["title"] == "新对话":
        session_repo.update_session(body.session_id, title=question[:20])

    # 3.取最近20条作为模型上下文（单一数据源）
    recent = session_repo.list_messages(body.session_id, limit=20)
    history = [{"role": m["role"], "content": m["content"]} for m in recent]

    async def event_stream():
        t0 = time.perf_counter()
        cfg = get_settings()
        model_mode = cfg.get("model_mode", "local")
        active_model = cfg.get("cloud_model", "") if model_mode == "cloud" else cfg.get("chat_model", "")
        endpoint = cfg.get("cloud_base_url", "") if model_mode == "cloud" else cfg.get("ollama_base_url", "")

        tokens: list[str] = []
        tool_calls: list[dict[str, Any]] = []
        sources: list[dict[str, Any]] = []

        try:
            if effective_kb_id:
                stream = rag_engine.stream_rag_events(
                    question,
                    effective_kb_id,
                    history=history[:-1],
                    selected_sources=body.selected_sources,
                )
            else:
                stream = stream_agent_events(history)

            async for event in stream:
                yield _sse(event)

                etype = event.get("type")
                if etype == "token":
                    tokens.append(event.get("content", ""))
                elif etype == "sources":
                    sources = event.get("sources", [])
                elif etype == "tool_start":
                    tool_calls.append(
                        {
                            "tool": event.get("tool", ""),
                            "input": event.get("input", {}),
                            "output": "",
                        }
                    )
                elif etype == "tool_end":
                    tool_name = event.get("tool", "")
                    output = event.get("output", "")
                    # 从后往前配对最近一次同名且未写入结果的 tool_start
                    for call in reversed(tool_calls):
                        if call["tool"] == tool_name and not call["output"]:
                            call["output"] = output
                            break
                    else:
                        tool_calls.append(
                            {"tool": tool_name, "input": {}, "output": output}
                        )

            # 4.流式结束后一次性落库助手消息、引用来源与工具调用摘要
            saved = session_repo.add_message(
                session_id=body.session_id,
                role="assistant",
                content="".join(tokens),
                sources=sources or None,
                tool_calls=tool_calls or None,
            )
            elapsed_ms = int((time.perf_counter() - t0) * 1000)
            yield _sse(
                {
                    "type": "done",
                    "message_id": saved["id"],
                    "meta": {
                        "model": active_model,
                        "model_mode": model_mode,
                        "endpoint": endpoint,
                        "elapsed_ms": elapsed_ms,
                        "mode": "rag" if effective_kb_id else "agent",
                    },
                }
            )
        except Exception as e:
            yield _sse({"type": "error", "message": str(e)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )