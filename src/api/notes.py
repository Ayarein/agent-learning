"""L2 应用服务层：轻量便签 CRUD 接口。"""

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from src.storage import note_repo

router = APIRouter(prefix="/api/notes", tags=["notes"])


class NoteCreateRequest(BaseModel):
    title: str = ""
    content: str = ""
    color: str = "default"
    pinned: bool = False


class NoteUpdateRequest(BaseModel):
    title: str | None = None
    content: str | None = None
    color: str | None = None
    pinned: bool | None = None


@router.get("")
async def list_notes(keyword: str | None = None) -> dict[str, Any]:
    return {"notes": note_repo.list_notes(keyword=keyword)}


@router.post("")
async def create_note(body: NoteCreateRequest) -> dict[str, Any]:
    if not body.title.strip() and not body.content.strip():
        raise HTTPException(status_code=400, detail="便签标题和内容不能同时为空")

    try:
        note = note_repo.create_note(
            title=body.title,
            content=body.content,
            color=body.color,
            pinned=body.pinned,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return {"note": note}


@router.patch("/{note_id}")
async def update_note(note_id: str, body: NoteUpdateRequest) -> dict[str, Any]:
    try:
        note = note_repo.update_note(
            note_id=note_id,
            title=body.title,
            content=body.content,
            color=body.color,
            pinned=body.pinned,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if note is None:
        raise HTTPException(status_code=404, detail="便签不存在")
    return {"note": note}


@router.delete("/{note_id}")
async def delete_note(note_id: str) -> dict[str, Any]:
    deleted = note_repo.delete_note(note_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="便签不存在")
    return {"deleted": True, "id": note_id}