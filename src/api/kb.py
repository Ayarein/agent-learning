"""L2 应用服务层：本地知识库管理、文档上传入库、删除同步与纯检索测试。"""

import asyncio
import shutil
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from src.core.rag import rag_engine
from src.storage import kb_repo
from src.storage.db import BASE_DIR

router = APIRouter(prefix="/api", tags=["kb"])

UPLOADS_DIR = BASE_DIR / "uploads"
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".doc", ".txt", ".md", ".xlsx"}


class KBCreateRequest(BaseModel):
    name: str
    description: str = ""


class KBUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None


class RetrieveRequest(BaseModel):
    query: str
    top_k: int = Field(default=5, ge=1, le=20)
    min_score: float = Field(default=0.45, ge=0.0, le=1.0)


# ---------------- 知识库 CRUD ----------------


@router.get("/kbs")
async def list_kbs() -> dict[str, Any]:
    return {"kbs": kb_repo.list_kbs()}


@router.post("/kbs")
async def create_kb(body: KBCreateRequest) -> dict[str, Any]:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="知识库名称不能为空")
    return kb_repo.create_kb(name=name, description=body.description.strip())


@router.patch("/kbs/{kb_id}")
async def update_kb(kb_id: str, body: KBUpdateRequest) -> dict[str, Any]:
    name = body.name.strip() if body.name is not None else None
    if name is not None and not name:
        raise HTTPException(status_code=400, detail="知识库名称不能为空")
    description = body.description.strip() if body.description is not None else None

    updated = kb_repo.update_kb(kb_id=kb_id, name=name, description=description)
    if updated is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return updated


@router.delete("/kbs/{kb_id}")
async def delete_kb(kb_id: str) -> dict[str, bool]:
    try:
        deleted = kb_repo.delete_kb(kb_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if not deleted:
        raise HTTPException(status_code=404, detail="知识库不存在")

    # 同步清理 ChromaDB 集合与本地上传目录
    await asyncio.to_thread(rag_engine.delete_collection, kb_id)
    await asyncio.to_thread(shutil.rmtree, UPLOADS_DIR / kb_id, True)
    return {"ok": True}


# ---------------- 文档管理 ----------------


@router.get("/kbs/{kb_id}/documents")
async def list_documents(kb_id: str) -> dict[str, Any]:
    if kb_repo.get_kb(kb_id) is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return {"documents": kb_repo.list_documents(kb_id)}


@router.post("/kbs/{kb_id}/documents")
async def upload_document(
    kb_id: str,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    if kb_repo.get_kb(kb_id) is None:
        raise HTTPException(status_code=404, detail="知识库不存在")

    # 只取纯文件名并校验后缀白名单，防止路径穿越
    original_name = Path(file.filename or "unnamed").name
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的文件类型：{ext or '无后缀'}，仅支持 {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    doc_id = uuid.uuid4().hex
    kb_dir = UPLOADS_DIR / kb_id
    kb_dir.mkdir(parents=True, exist_ok=True)
    save_path = kb_dir / f"{doc_id}{ext}"

    content = await file.read()
    await asyncio.to_thread(save_path.write_bytes, content)

    kb_repo.create_document(
        doc_id=doc_id,
        kb_id=kb_id,
        filename=original_name,
        file_path=str(save_path),
        file_size=len(content),
    )

    result = await asyncio.to_thread(
        rag_engine.process_document,
        str(save_path),
        kb_id,
        original_name,
        doc_id,
    )

    if result.get("status") == "completed":
        updated = kb_repo.update_document_status(
            doc_id=doc_id,
            status="completed",
            chunk_count=int(result.get("chunk_count", 0)),
        )
    else:
        updated = kb_repo.update_document_status(
            doc_id=doc_id,
            status="failed",
            chunk_count=0,
            error_msg=result.get("error", "文档解析失败"),
        )

    return updated or kb_repo.get_document(doc_id)  # type: ignore[return-value]


@router.get("/kbs/{kb_id}/documents/{doc_id}/content")
async def get_document_content(kb_id: str, doc_id: str) -> dict[str, Any]:
    """读取知识库中已上传文档的解析全文，供引用抽屉查看完整文档。"""
    doc = kb_repo.get_document(doc_id)
    if doc is None or doc["kb_id"] != kb_id:
        raise HTTPException(status_code=404, detail="文档不存在")
    file_path = Path(doc["file_path"])
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="本地源文件不存在")
    text = await asyncio.to_thread(rag_engine._parse_file, str(file_path))
    return {
        "id": doc["id"],
        "filename": doc["filename"],
        "content": text,
    }


@router.delete("/kbs/{kb_id}/documents/{doc_id}")
async def delete_document(kb_id: str, doc_id: str) -> dict[str, bool]:
    doc = kb_repo.get_document(doc_id)
    if doc is None or doc["kb_id"] != kb_id:
        raise HTTPException(status_code=404, detail="文档不存在")

    # 同步清理 ChromaDB 切片、磁盘文件与 SQLite 记录
    await asyncio.to_thread(rag_engine.delete_document, doc_id, kb_id)
    Path(doc["file_path"]).unlink(missing_ok=True)
    kb_repo.delete_document(doc_id)
    return {"ok": True}


# ---------------- 纯检索测试 ----------------


@router.post("/kbs/{kb_id}/retrieve")
async def retrieve_documents(kb_id: str, body: RetrieveRequest) -> dict[str, Any]:
    if kb_repo.get_kb(kb_id) is None:
        raise HTTPException(status_code=404, detail="知识库不存在")

    query = body.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="检索问题不能为空")

    results = await asyncio.to_thread(
        rag_engine.retrieve,
        query,
        kb_id,
        body.top_k,
        body.min_score,
    )
    return {"results": results}