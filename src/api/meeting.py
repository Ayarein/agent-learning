"""L2 应用服务层：智能会议转写解析、SSE 流式纪要生成与归档管理接口。"""

import asyncio
import io
import json
import re
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from src.core.meeting import (
    MEETING_STYLES,
    build_meeting_messages,
    extract_transcript_from_bytes,
    stream_meeting_summary,
)
from src.storage import meeting_repo

router = APIRouter(prefix="/api/meetings", tags=["meetings"])

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10MB


class MeetingSummarizeRequest(BaseModel):
    transcript: str
    title: str = ""
    participants: str = ""
    source_filename: str = ""
    style: str = "standard"
    meeting_id: str | None = None


class MeetingUpdateRequest(BaseModel):
    title: str | None = None
    participants: str | None = None
    summary_md: str | None = None


class DocxExportRequest(BaseModel):
    title: str = "文档成果"
    content: str = ""


def _build_docx_bytes(title: str, content: str) -> bytes:
    """将 Markdown 文本转换为简洁可读的 Word (.docx) 字节流。"""
    import docx
    from docx.shared import Pt

    doc = docx.Document()
    clean_title = (title or "文档成果").strip()
    doc.add_heading(clean_title, level=0)

    for raw_line in (content or "").splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith("### "):
            doc.add_heading(stripped[4:].strip(), level=3)
        elif stripped.startswith("## "):
            doc.add_heading(stripped[3:].strip(), level=2)
        elif stripped.startswith("# "):
            doc.add_heading(stripped[2:].strip(), level=1)
        elif re.match(r"^[-*+]\s+", stripped):
            text = re.sub(r"^[-*+]\s+", "", stripped)
            text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
            p = doc.add_paragraph(text, style="List Bullet")
            for run in p.runs:
                run.font.size = Pt(10.5)
        elif re.match(r"^\d+\.\s+", stripped):
            text = re.sub(r"^\d+\.\s+", "", stripped)
            text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
            p = doc.add_paragraph(text, style="List Number")
            for run in p.runs:
                run.font.size = Pt(10.5)
        else:
            text = re.sub(r"\*\*(.+?)\*\*", r"\1", stripped)
            p = doc.add_paragraph(text)
            for run in p.runs:
                run.font.size = Pt(10.5)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _sse(payload: dict[str, Any]) -> str:
    """将事件字典格式化为标准 SSE 数据帧。"""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.get("/styles")
async def get_meeting_styles() -> dict[str, Any]:
    return {
        "styles": [
            {"id": style_id, "label": preset["label"]}
            for style_id, preset in MEETING_STYLES.items()
        ]
    }


@router.post("/parse-file")
async def parse_meeting_file(file: UploadFile = File(...)) -> dict[str, Any]:
    filename = file.filename or ""
    data = await file.read()

    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="文件大小不能超过 10MB")

    try:
        transcript = await asyncio.to_thread(
            extract_transcript_from_bytes,
            filename,
            data,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"文件解析失败：{e}")

    return {
        "filename": filename,
        "transcript": transcript,
        "char_count": len(transcript),
    }


@router.post("/summarize")
async def summarize_meeting(body: MeetingSummarizeRequest):
    # 1. 先校验入参（非空、长度上限、风格合法性），再开启 SSE 流
    try:
        build_meeting_messages(
            transcript=body.transcript,
            title=body.title,
            participants=body.participants,
            style=body.style,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 2. 校验通过后流式输出，完成后自动归档到 SQLite
    async def event_stream():
        chunks: list[str] = []
        try:
            async for event in stream_meeting_summary(
                transcript=body.transcript,
                title=body.title,
                participants=body.participants,
                style=body.style,
            ):
                if event.get("type") == "token":
                    chunks.append(event.get("content", ""))
                yield _sse(event)

            full_summary = "".join(chunks).strip()
            saved: dict[str, Any] | None = None
            if full_summary:
                if body.meeting_id:
                    saved = meeting_repo.update_meeting(
                        meeting_id=body.meeting_id,
                        title=body.title or None,
                        participants=body.participants or None,
                        summary_md=full_summary,
                    )
                if saved is None:
                    saved = meeting_repo.create_meeting(
                        title=body.title,
                        transcript=body.transcript,
                        summary_md=full_summary,
                        participants=body.participants,
                        source_filename=body.source_filename,
                    )

            yield _sse({"type": "done", "meeting": saved})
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


@router.get("")
async def list_meetings(keyword: str | None = None) -> dict[str, Any]:
    return {"meetings": meeting_repo.list_meetings(keyword=keyword)}


@router.get("/{meeting_id}")
async def get_meeting_detail(meeting_id: str) -> dict[str, Any]:
    meeting = meeting_repo.get_meeting(meeting_id)
    if meeting is None:
        raise HTTPException(status_code=404, detail="会议记录不存在")
    return meeting


@router.patch("/{meeting_id}")
async def update_meeting_detail(
    meeting_id: str,
    body: MeetingUpdateRequest,
) -> dict[str, Any]:
    updated = meeting_repo.update_meeting(
        meeting_id=meeting_id,
        title=body.title,
        participants=body.participants,
        summary_md=body.summary_md,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="会议记录不存在")
    return updated


@router.delete("/{meeting_id}")
async def delete_meeting_detail(meeting_id: str) -> dict[str, bool]:
    deleted = meeting_repo.delete_meeting(meeting_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="会议记录不存在")
    return {"deleted": True}


@router.post("/export-docx")
async def export_docx(body: DocxExportRequest) -> Response:
    """导出 Markdown 成果为 Word (.docx) 文件。"""
    if not body.content.strip():
        raise HTTPException(status_code=400, detail="导出内容不能为空")

    docx_bytes = await asyncio.to_thread(_build_docx_bytes, body.title, body.content)
    safe_name = re.sub(r'[\\/:*?"<>|]+', "_", (body.title or "文档成果").strip()) or "文档成果"
    encoded_name = quote(f"{safe_name}.docx")
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": f"attachment; filename=\"export.docx\"; filename*=UTF-8''{encoded_name}"
        },
    )