"""L2 应用服务层：Projects 本地文件夹工作区 CRUD 与智能递归增量同步。"""

from __future__ import annotations

import asyncio
import os
import shutil
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from src.api.kb import ALLOWED_EXTENSIONS, UPLOADS_DIR
from src.core.rag import rag_engine
from src.storage import kb_repo, project_repo

router = APIRouter(prefix="/api", tags=["projects"])

IGNORED_DIRS = {
    ".git",
    ".svn",
    ".hg",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".cache",
    ".idea",
    ".vscode",
    "target",
}
MAX_SYNC_FILES = 100
MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB


class ProjectCreateRequest(BaseModel):
    name: str
    folder_path: str
    description: str = ""
    auto_sync: bool = True


class ProjectUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    folder_path: str | None = None


def _scan_folder_candidates(root: Path) -> tuple[list[tuple[str, Path, int, float]], list[str]]:
    """递归扫描目录下支持的文档，跳过版本库/依赖目录与临时锁文件。"""
    candidates: list[tuple[str, Path, int, float]] = []
    skipped_notes: list[str] = []

    for dirpath, dirnames, filenames in os.walk(root):
        # 原地剪枝忽略目录和隐藏目录
        dirnames[:] = sorted(
            d for d in dirnames if d not in IGNORED_DIRS and not d.startswith(".")
        )
        for fname in sorted(filenames):
            if fname.startswith(".") or fname.startswith("~$"):
                continue
            ext = Path(fname).suffix.lower()
            if ext not in ALLOWED_EXTENSIONS:
                continue

            full_path = Path(dirpath) / fname
            rel_path = full_path.relative_to(root).as_posix()
            try:
                st = full_path.stat()
            except OSError:
                continue

            if st.st_size == 0:
                continue
            if st.st_size > MAX_FILE_BYTES:
                skipped_notes.append(f"{rel_path}（超过 20MB 跳过）")
                continue

            candidates.append((rel_path, full_path, st.st_size, st.st_mtime))
            if len(candidates) >= MAX_SYNC_FILES:
                skipped_notes.append(f"单次同步已达上限 {MAX_SYNC_FILES} 份文档")
                return candidates, skipped_notes

    return candidates, skipped_notes


def _sync_project_folder_sync(project: dict[str, Any]) -> dict[str, Any]:
    """同步执行项目文件夹的增量向量化索引。"""
    root = Path(project["folder_path"])
    if not root.is_dir():
        raise FileNotFoundError(f"本地文件夹不存在或无法访问：{root}")

    project_id = project["id"]
    kb_id = project["kb_id"]

    existing = {f["rel_path"]: f for f in project_repo.list_synced_files(project_id)}
    candidates, notes = _scan_folder_candidates(root)
    seen_rel_paths: set[str] = set()

    added = 0
    updated = 0
    skipped = 0
    removed = 0
    failed = 0
    errors: list[str] = list(notes)

    for rel_path, full_path, fsize, fmtime in candidates:
        seen_rel_paths.add(rel_path)
        prev = existing.get(rel_path)

        # 未变更且之前成功入库，则增量跳过
        if (
            prev is not None
            and prev.get("status") == "completed"
            and prev["file_size"] == fsize
            and abs(prev["mtime"] - fmtime) < 0.01
        ):
            skipped += 1
            continue

        # 若为已存在文件更新，先清理旧向量和文档记录
        if prev is not None:
            rag_engine.delete_document(prev["doc_id"], kb_id)
            kb_repo.delete_document(prev["doc_id"])

        doc_id = uuid.uuid4().hex
        kb_repo.create_document(
            doc_id=doc_id,
            kb_id=kb_id,
            filename=rel_path,
            file_path=str(full_path),
            file_size=fsize,
        )

        res = rag_engine.process_document(
            str(full_path),
            kb_id,
            rel_path,
            doc_id,
        )
        if res.get("status") == "completed":
            kb_repo.update_document_status(
                doc_id=doc_id,
                status="completed",
                chunk_count=int(res.get("chunk_count", 0)),
            )
            project_repo.upsert_synced_file(
                project_id=project_id,
                rel_path=rel_path,
                abs_path=str(full_path),
                file_size=fsize,
                mtime=fmtime,
                doc_id=doc_id,
            )
            if prev is None:
                added += 1
            else:
                updated += 1
        else:
            err_msg = str(res.get("error", "解析失败"))
            kb_repo.update_document_status(
                doc_id=doc_id,
                status="failed",
                chunk_count=0,
                error_msg=err_msg,
            )
            project_repo.upsert_synced_file(
                project_id=project_id,
                rel_path=rel_path,
                abs_path=str(full_path),
                file_size=fsize,
                mtime=fmtime,
                doc_id=doc_id,
            )
            failed += 1
            errors.append(f"{rel_path}（{err_msg}）")

    # 清理本地已删除文件的旧索引（仅当未触达上限截断时清理，避免误删）
    if len(candidates) < MAX_SYNC_FILES:
        for rel_path, prev in existing.items():
            if rel_path not in seen_rel_paths:
                rag_engine.delete_document(prev["doc_id"], kb_id)
                kb_repo.delete_document(prev["doc_id"])
                project_repo.delete_synced_file(project_id, rel_path)
                removed += 1

    project_repo.touch_project(project_id)
    refreshed = project_repo.get_project(project_id)

    return {
        "added": added,
        "updated": updated,
        "skipped": skipped,
        "removed": removed,
        "failed": failed,
        "total_indexed": refreshed["doc_count"] if refreshed else 0,
        "errors": errors[:10],
    }


def _open_tk_folder_dialog() -> dict[str, Any]:
    """浏览器调试模式下的原生目录选择弹窗兜底。"""
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        folder = filedialog.askdirectory(title="选择项目工作区文件夹")
    finally:
        root.destroy()
    if not folder:
        return {"ok": False, "cancelled": True, "path": ""}
    return {"ok": True, "cancelled": False, "path": str(Path(folder).resolve())}


@router.post("/projects/pick-folder")
async def pick_folder() -> dict[str, Any]:
    try:
        return await asyncio.to_thread(_open_tk_folder_dialog)
    except Exception as e:
        return {"ok": False, "cancelled": False, "path": "", "error": str(e)}


@router.get("/projects")
async def list_projects() -> dict[str, Any]:
    return {"projects": project_repo.list_projects()}


@router.post("/projects")
async def create_project(body: ProjectCreateRequest) -> dict[str, Any]:
    folder_raw = body.folder_path.strip()
    if not folder_raw:
        raise HTTPException(status_code=400, detail="请选择或输入有效的本地文件夹路径")

    folder = Path(folder_raw).expanduser().resolve()
    if not folder.is_dir():
        raise HTTPException(status_code=400, detail=f"文件夹不存在：{folder}")

    name = body.name.strip() or folder.name or "未命名项目"
    kb = kb_repo.create_kb(
        name=f"项目 · {name}",
        description=f"工作区目录：{folder}",
    )
    project = project_repo.create_project(
        name=name,
        folder_path=str(folder),
        kb_id=kb["id"],
        description=body.description.strip(),
    )

    sync_summary: dict[str, Any] | None = None
    if body.auto_sync:
        sync_summary = await asyncio.to_thread(_sync_project_folder_sync, project)
        project = project_repo.get_project(project["id"]) or project

    return {"project": project, "sync_summary": sync_summary}


@router.patch("/projects/{project_id}")
async def update_project(project_id: str, body: ProjectUpdateRequest) -> dict[str, Any]:
    proj = project_repo.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="项目不存在")

    name = body.name.strip() if body.name is not None else None
    if name is not None and not name:
        raise HTTPException(status_code=400, detail="项目名称不能为空")

    folder_path: str | None = None
    if body.folder_path is not None:
        folder = Path(body.folder_path.strip()).expanduser().resolve()
        if not folder.is_dir():
            raise HTTPException(status_code=400, detail=f"文件夹不存在：{folder}")
        folder_path = str(folder)

    updated = project_repo.update_project(
        project_id=project_id,
        name=name,
        description=body.description.strip() if body.description is not None else None,
        folder_path=folder_path,
    )
    if name is not None and updated is not None:
        kb_repo.update_kb(updated["kb_id"], name=f"项目 · {name}")
    return updated  # type: ignore[return-value]


@router.delete("/projects/{project_id}")
async def delete_project(project_id: str) -> dict[str, bool]:
    deleted = project_repo.delete_project(project_id)
    if deleted is None:
        raise HTTPException(status_code=404, detail="项目不存在")

    # 清理项目专属知识库及 Chroma 集合（不删除用户本地工作区里的真实文件）
    kb_id = deleted["kb_id"]
    try:
        kb_repo.delete_kb(kb_id)
    except ValueError:
        pass
    await asyncio.to_thread(rag_engine.delete_collection, kb_id)
    await asyncio.to_thread(shutil.rmtree, UPLOADS_DIR / kb_id, True)
    return {"ok": True}


@router.get("/projects/{project_id}/files")
async def list_project_files(project_id: str) -> dict[str, Any]:
    proj = project_repo.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="项目不存在")
    return {"files": project_repo.list_synced_files(project_id)}


@router.post("/projects/{project_id}/sync")
async def sync_project(project_id: str) -> dict[str, Any]:
    proj = project_repo.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="项目不存在")
    try:
        summary = await asyncio.to_thread(_sync_project_folder_sync, proj)
    except FileNotFoundError as e:
        raise HTTPException(status_code=400, detail=str(e))
    refreshed = project_repo.get_project(project_id) or proj
    return {"project": refreshed, "sync_summary": summary}
