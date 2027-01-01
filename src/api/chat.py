"""L2 应用服务层：会话管理与 SSE 流式对话编排。"""

import json
import time
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from src.core.agent import stream_agent_events
from src.core.rag import rag_engine
from src.core.web_reader import extract_urls, fetch_public_webpage
from src.storage import kb_repo, project_repo, session_repo
from src.storage.settings_repo import get_settings

router = APIRouter(prefix="/api", tags=["chat"])


class SessionCreateRequest(BaseModel):
    title: str = "新对话"
    kb_id: str | None = None
    project_id: str | None = None


class SessionUpdateRequest(BaseModel):
    title: str | None = None
    pinned: bool | None = None
    kb_id: str | None = None
    project_id: str | None = None


class WebAttachmentItem(BaseModel):
    url: str
    title: str = ""
    content: str = ""


class ChatRequest(BaseModel):
    session_id: str
    question: str
    kb_id: str | None = None
    selected_sources: list[dict[str, Any]] | None = None
    web_attachments: list[WebAttachmentItem] | None = None
    auto_web_fetch: bool = False
    enable_thinking: bool = False
    retry: bool = False


def _sse(payload: dict[str, Any]) -> str:
    """将事件字典格式化为标准 SSE 数据帧。"""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.get("/sessions")
async def list_sessions(keyword: str | None = Query(default=None)) -> dict[str, Any]:
    return {"sessions": session_repo.list_sessions(keyword=keyword)}


@router.post("/sessions")
async def create_session(body: SessionCreateRequest) -> dict[str, Any]:
    kb_id = body.kb_id
    project_id = body.project_id
    if project_id:
        proj = project_repo.get_project(project_id)
        if proj is None:
            raise HTTPException(status_code=404, detail="项目不存在")
        if kb_id is None:
            kb_id = proj["kb_id"]
    return session_repo.create_session(title=body.title, kb_id=kb_id, project_id=project_id)


@router.patch("/sessions/{session_id}")
async def update_session(session_id: str, body: SessionUpdateRequest) -> dict[str, Any]:
    # 用 model_fields_set 区分“未传字段”与“显式传 null 清空”
    kb_id: Any = (
        body.kb_id if "kb_id" in body.model_fields_set else session_repo._UNSET
    )
    project_id: Any = (
        body.project_id if "project_id" in body.model_fields_set else session_repo._UNSET
    )
    if project_id not in (session_repo._UNSET, None):
        proj = project_repo.get_project(project_id)
        if proj is None:
            raise HTTPException(status_code=404, detail="项目不存在")
        if kb_id is session_repo._UNSET:
            kb_id = proj["kb_id"]
    updated = session_repo.update_session(
        session_id=session_id,
        title=body.title,
        pinned=body.pinned,
        kb_id=kb_id,
        project_id=project_id,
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

    # 校验本次生效的知识库（请求显式传值优先，否则沿用会话或所属项目绑定）
    effective_kb_id = (
        body.kb_id if "kb_id" in body.model_fields_set else session["kb_id"]
    )
    if effective_kb_id is None and session.get("project_id"):
        proj = project_repo.get_project(session["project_id"])
        if proj is not None:
            effective_kb_id = proj["kb_id"]
    if effective_kb_id is not None and kb_repo.get_kb(effective_kb_id) is None:
        raise HTTPException(status_code=404, detail="知识库不存在")

    # 1.先落库用户消息（确保异常不丢提问）；慢响应重试若末尾已是同条用户消息则直接复用，避免重复落库
    skip_user_insert = False
    if body.retry:
        tail = session_repo.list_messages(body.session_id, limit=1)
        if tail and tail[-1]["role"] == "user" and tail[-1]["content"] == question:
            skip_user_insert = True

    if not skip_user_insert:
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
        first_visible_ms: int | None = None

        try:
            # 收集本次附加网页 + （开启开关时）自动抓取消息中的公开 URL
            web_docs: list[dict[str, Any]] = []
            seen_urls: set[str] = set()
            for item in body.web_attachments or []:
                u = item.url.strip()
                if not u or u in seen_urls:
                    continue
                seen_urls.add(u)
                if item.content.strip():
                    web_docs.append(
                        {
                            "url": u,
                            "title": item.title.strip() or u,
                            "content": item.content.strip(),
                        }
                    )
                else:
                    yield _sse({"type": "tool_start", "tool": "read_webpage", "input": {"url": u}})
                    tool_calls.append({"tool": "read_webpage", "input": {"url": u}, "output": ""})
                    try:
                        fetched = await fetch_public_webpage(u)
                        web_docs.append(fetched)
                        summary = f"已读取《{fetched['title']}》（{fetched['char_count']} 字）"
                        tool_calls[-1]["output"] = summary
                        yield _sse({"type": "tool_end", "tool": "read_webpage", "output": summary})
                    except Exception as we:
                        err_out = f"读取失败：{we}"
                        tool_calls[-1]["output"] = err_out
                        yield _sse({"type": "tool_end", "tool": "read_webpage", "output": err_out})

            if body.auto_web_fetch:
                for u in extract_urls(question):
                    if u in seen_urls:
                        continue
                    seen_urls.add(u)
                    yield _sse({"type": "tool_start", "tool": "read_webpage", "input": {"url": u}})
                    tool_calls.append({"tool": "read_webpage", "input": {"url": u}, "output": ""})
                    try:
                        fetched = await fetch_public_webpage(u)
                        web_docs.append(fetched)
                        summary = f"已读取《{fetched['title']}》（{fetched['char_count']} 字）"
                        tool_calls[-1]["output"] = summary
                        yield _sse({"type": "tool_end", "tool": "read_webpage", "output": summary})
                    except Exception as we:
                        err_out = f"读取失败：{we}"
                        tool_calls[-1]["output"] = err_out
                        yield _sse({"type": "tool_end", "tool": "read_webpage", "output": err_out})

            web_sources = [
                {
                    "content": d["content"][:1800],
                    "source": f"{d['title']} ({d['url']})",
                    "score": 1.0,
                }
                for d in web_docs
            ]

            effective_question = question
            effective_history = history
            if web_docs:
                web_context = "\n\n".join(
                    f"[网页 {i + 1}] 标题：{d['title']}\n链接：{d['url']}\n正文：\n{d['content'][:4500]}"
                    for i, d in enumerate(web_docs)
                )
                enriched = (
                    f"以下是已读取的公开网页内容，请结合这些网页信息回答用户问题：\n\n"
                    f"{web_context}\n\n用户问题：{question}"
                )
                effective_question = enriched
                effective_history = [*history[:-1], {"role": "user", "content": enriched}]

            if effective_kb_id:
                stream = rag_engine.stream_rag_events(
                    effective_question,
                    effective_kb_id,
                    history=history[:-1],
                    selected_sources=body.selected_sources,
                    enable_thinking=body.enable_thinking,
                )
            else:
                if web_sources:
                    sources = web_sources
                    yield _sse({"type": "sources", "sources": sources})
                stream = stream_agent_events(
                    effective_history,
                    enable_thinking=body.enable_thinking,
                )

            async for event in stream:
                if event.get("type") == "sources" and web_sources:
                    merged_sources = [*(event.get("sources") or []), *web_sources]
                    sources = merged_sources
                    yield _sse({"type": "sources", "sources": merged_sources})
                    continue

                etype = event.get("type")
                if etype in ("token", "thinking") and first_visible_ms is None:
                    first_visible_ms = int((time.perf_counter() - t0) * 1000)

                yield _sse(event)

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
                        "first_token_ms": first_visible_ms,
                        "enable_thinking": body.enable_thinking,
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