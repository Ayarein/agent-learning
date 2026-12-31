"""L2 应用服务层：创作中心模板列表、SSE 流式生成与发回对话接口。"""

import json
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from src.core.creation import (
    build_rewrite_messages,
    get_template,
    list_templates,
    render_user_prompt,
    stream_creation_events,
    stream_rewrite_events,
)
from src.storage import session_repo

router = APIRouter(prefix="/api/creation", tags=["creation"])


class CreationGenerateRequest(BaseModel):
    template_id: str
    fields: dict[str, Any] = Field(default_factory=dict)


class CreationRewriteRequest(BaseModel):
    text: str
    mode: str = "concise"
    instruction: str = ""
    context: str = ""


class SendToChatRequest(BaseModel):
    template_id: str
    fields: dict[str, Any] = Field(default_factory=dict)
    content: str
    title: str | None = None


def _sse(payload: dict[str, Any]) -> str:
    """将事件字典格式化为标准 SSE 数据帧。"""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.get("/templates")
async def get_creation_templates() -> dict[str, Any]:
    return {"templates": list_templates()}


@router.post("/generate")
async def generate_creation(body: CreationGenerateRequest):
    # 1.先校验模板与必填项，再开启SSE
    template = get_template(body.template_id)
    if template is None:
        raise HTTPException(status_code=404, detail="创作模板不存在")

    try:
        render_user_prompt(template, body.fields)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 2.校验通过后流式输出
    async def event_stream():
        try:
            async for event in stream_creation_events(body.template_id, body.fields):
                yield _sse(event)
            yield _sse({"type": "done"})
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


@router.post("/send-to-chat")
async def send_creation_to_chat(body: SendToChatRequest) -> dict[str, str]:
    content = body.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="创作内容不能为空")

    template = get_template(body.template_id)
    if template is None:
        raise HTTPException(status_code=404, detail="创作模板不存在")

    # 拼装user需求摘要：若表单缺失必填项则退回简短提示，避免中断发回对话
    try:
        prompt_summary = f"请帮我创作【{template['name']}】：\n{render_user_prompt(template, body.fields)}"
    except ValueError:
        prompt_summary = f"请帮我创作【{template['name']}】。"

    session_title = (body.title or "").strip() or f"创作 · {template['name']}"
    session = session_repo.create_session(title=session_title)

    # 方案B：依次写入user和assistant
    session_repo.add_message(
        session_id=session["id"],
        role="user",
        content=prompt_summary,
    )
    session_repo.add_message(
        session_id=session["id"],
        role="assistant",
        content=content,
    )

    return {"session_id": session["id"], "title": session["title"]}


@router.post("/rewrite")
async def rewrite_creation_selection(body: CreationRewriteRequest):
    """对成果区 / 创作区选中的局部文本进行轻量流式改写。"""
    try:
        build_rewrite_messages(
            text=body.text,
            mode=body.mode,
            instruction=body.instruction,
            context=body.context,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    async def event_stream():
        try:
            async for event in stream_rewrite_events(
                text=body.text,
                mode=body.mode,
                instruction=body.instruction,
                context=body.context,
            ):
                yield _sse(event)
            yield _sse({"type": "done"})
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